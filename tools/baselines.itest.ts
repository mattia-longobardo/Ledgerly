import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@domain/platform/context";
import { getDb } from "@domain/platform/db/client";
import { deleteFolder, ensureBucket } from "@domain/platform/storage";
import { numbersSnapshot } from "../scripts/numbers-snapshot";
import { canonical } from "../scripts/snapshot-format";
import { closeDatabase, resetDatabase } from "../test/db";
import { contextFor } from "../test/fixtures";
import {
  REFERENCE_NOW,
  seedReferencePayslips,
  seedReferenceUser,
  type ReferenceUser,
} from "../test/reference-user";
import { authAccounts } from "@domain/platform/auth/schema";

// The reference files of the rewrite plan (docs/design/rewrite-plan/10-modularity.md §10.10): what
// the read services (B2, the numbers snapshot), the REST API and the MCP tools (B4, the contract)
// answer about the reference user of `test/reference-user.ts`, with the clock stopped at
// `REFERENCE_NOW`. A refactor must leave every byte of `baselines/numbers/` and
// `baselines/contract/` as it is. A change that is meant — a new route, a decision that moves a
// number — rewrites them with `npm run test:integration -- src/baselines.itest.ts -u`, in a commit
// that says why.

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/server", () => ({ after: () => {} }));

const { getAuth, invalidateAuth } = await import("@domain/platform/auth/auth");
const { createApiClient } = await import("../apps/web/src/platform/auth/api-clients");
const { resetRateLimits } = await import("../apps/web/src/platform/api/rate-limit");
// `/api/v1` and the MCP tools of the reads as the web process serves them (R2: `apps/api` included).
const { api, reads } = await import("../apps/web/src/app/api/v1/[[...route]]/composition");
const { handleMcp } = await import("../apps/web/src/platform/mcp/handler");

const ORIGIN = "http://127.0.0.1:3000";
const MCP = `${ORIGIN}/api/mcp`;
const PASSWORD = "correct-horse-battery";
const BASELINES = join(process.cwd(), "baselines");

let ctx: Ctx;
let user: ReferenceUser;

/** A signed-in person whose only door is SSO, so no TOTP is owed (as in `api.itest.ts`). */
async function referencePerson(): Promise<Ctx> {
  const auth = await getAuth();
  const email = "reference@example.test";
  const created = await auth.api.createUser({ body: { email, password: PASSWORD, name: "Reference" } });
  const { headers } = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  await getDb()
    .delete(authAccounts)
    .where(and(eq(authAccounts.userId, created.user.id), eq(authAccounts.providerId, "credential")));
  const jar = headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .filter((pair) => !pair.endsWith("="));
  requestHeaders = new Headers({ cookie: jar.join("; ") });
  return contextFor(created.user.id);
}

async function tokenFor(scopes: string[], resource: string): Promise<string> {
  const minted = await createApiClient({ name: `reference ${resource}`, scopes: scopes as never });
  const response = await (
    await getAuth()
  ).handler(
    new Request(`${ORIGIN}/api/auth/oauth2/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${minted.clientId}:${minted.clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({ grant_type: "client_credentials", resource }).toString(),
    }),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { access_token: string }).access_token;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const INSTANT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g;

/**
 * The two things a run cannot repeat, made repeatable without losing what they say: an identifier
 * becomes its order of first appearance (so "the same account" is still the same), and an instant
 * the database stamped with its own clock — the only ones after `REFERENCE_NOW` — becomes `<now>`.
 */
function repeatable(answers: unknown): string {
  const seen = new Map<string, string>();
  return `${JSON.stringify(answers, null, 1)}\n`
    .replace(UUID, (id) => {
      const key = id.toLowerCase();
      if (!seen.has(key)) seen.set(key, `<id-${seen.size + 1}>`);
      return seen.get(key)!;
    })
    .replace(INSTANT, (instant) => (new Date(instant) > REFERENCE_NOW ? "<now>" : instant));
}

beforeAll(async () => {
  await ensureBucket();
  await resetDatabase();
  invalidateAuth();
  resetRateLimits();
  // Only `Date` is faked: the pool's own timers must keep running.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(REFERENCE_NOW);
  ctx = await referencePerson();
  // The payslips go through the bucket, and S3 refuses a request signed five years from now: they
  // are read with the real clock, between the sign-in and everything else. None of their numbers
  // comes from the clock.
  vi.useRealTimers();
  await seedReferencePayslips(ctx);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(REFERENCE_NOW);
  user = await seedReferenceUser(ctx, (instant) => vi.setSystemTime(instant));
}, 120_000);

afterAll(async () => {
  vi.useRealTimers();
  await deleteFolder("payslips/");
  await resetDatabase();
  await closeDatabase();
});

describe("the reference user", () => {
  it("has the same numbers as the reference file, twice in a row (B2)", async () => {
    const first = canonical(await numbersSnapshot(ctx, REFERENCE_NOW));
    const second = canonical(await numbersSnapshot(ctx, REFERENCE_NOW));
    expect(second).toBe(first);
    await expect(first).toMatchFileSnapshot(join(BASELINES, "numbers/reference.json"));
  });

  it("reads every number in a session that cannot write (release N6: no read writes)", async () => {
    // Before N6 the fund pages wrote the public tariff on every read, so the production snapshot
    // could not run in a read-only transaction. Every read service of the snapshot now runs on a
    // pool whose sessions are read-only: one that writes fails here, with the name of its table.
    const cache = globalThis as unknown as { ledgerlyPool?: Pool; ledgerlyDb?: unknown };
    const { ledgerlyPool: pool, ledgerlyDb: db } = cache;
    const readOnly = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 2,
      options: "-c default_transaction_read_only=on",
    });
    cache.ledgerlyPool = readOnly;
    cache.ledgerlyDb = undefined;
    try {
      await expect(readOnly.query("create temporary table writes_are_refused (n int)")).rejects.toThrow(
        /read-only/,
      );
      const read = canonical(await numbersSnapshot(ctx, REFERENCE_NOW));
      await expect(read).toMatchFileSnapshot(join(BASELINES, "numbers/reference.json"));
    } finally {
      cache.ledgerlyPool = pool;
      cache.ledgerlyDb = db;
      await readOnly.end();
    }
  });

  it("gets the same answers from every route of /api/v1 (B4)", async () => {
    const token = await tokenFor(["read", "write", "imports", "investments:read"], `${ORIGIN}/api/v1`);
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await api.fetch(
        new Request(`http://ledgerly.test/api/v1${path}`, {
          method,
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      return { status: response.status, body: await response.json() };
    };
    const answers: Record<string, unknown> = {};
    for (const path of [
      "/accounts",
      `/accounts/${user.checkingId}/balances`,
      `/accounts/${user.checkingId}/balances?limit=2`,
      "/transactions?from=2031-09-01&to=2031-10-15",
      `/transactions?account=${user.checkingId}&type=income&limit=2`,
      "/summary",
      "/investments",
      "/investments?period=all",
      `/investments/${user.brokerId}/holdings`,
      "/timeoff/2031",
      "/nothing-here",
      "/payroll/payslips",
      "/payroll/codes",
    ]) {
      answers[`GET ${path}`] = await call("GET", path);
    }
    // Funds (R2): the home of «All», and the first fund's Overview of «All».
    const fundsHome = await call("GET", "/funds?period=all");
    answers["GET /funds?period=all"] = fundsHome;
    const firstFund = (fundsHome.body as { funds: { id: string }[] }).funds[0].id;
    answers[`GET /funds/${firstFund}?period=all`] = await call("GET", `/funds/${firstFund}?period=all`);
    // Last, because it writes: the answer of the one writing route that needs no file.
    answers[`POST /accounts/${user.savingsId}/balances`] = await call(
      "POST",
      `/accounts/${user.savingsId}/balances`,
      { on: "2031-10-15", balance: "12050.00" },
    );
    // Investments (R2), after the write so the identifiers above keep their numbers: the home of
    // «All», and the broker's Overview of «All». The balance written is no service's.
    for (const path of ["/investments/home?period=all", `/investments/${user.brokerId}?period=all`]) {
      answers[`GET ${path}`] = await call("GET", path);
    }
    await expect(repeatable(answers)).toMatchFileSnapshot(join(BASELINES, "contract/api.json"));
  });

  it("gets the same answers from every MCP tool, and the same list of tools (B4)", async () => {
    const token = await tokenFor(["read", "investments:read"], MCP);
    let rpcId = 0;
    const rpc = async (method: string, params: unknown) => {
      const response = await handleMcp(
        new Request(MCP, {
          method: "POST",
          headers: {
            accept: "application/json, text/event-stream",
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: (rpcId += 1), method, params }),
        }),
        reads,
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as { result: unknown }).result;
    };
    const tool = async (name: string, args: Record<string, unknown> = {}) => {
      const result = (await rpc("tools/call", { name, arguments: args })) as {
        content: { text: string }[];
        isError?: boolean;
      };
      return { isError: result.isError ?? false, answer: JSON.parse(result.content[0].text) as unknown };
    };
    const answers: Record<string, unknown> = { "tools/list": await rpc("tools/list", {}) };
    answers.get_summary = await tool("get_summary");
    answers.list_accounts = await tool("list_accounts");
    answers.get_account_balances = await tool("get_account_balances", {
      account_id: user.checkingId,
      limit: 3,
    });
    answers.list_transactions = await tool("list_transactions", { from: "2031-09-01", to: "2031-10-15" });
    answers.list_budgets = await tool("list_budgets", { month: "2031-10" });
    answers.list_pockets = await tool("list_pockets");
    answers.list_subscriptions = await tool("list_subscriptions");
    answers.list_interest_rules = await tool("list_interest_rules");
    const listed = answers.list_interest_rules as { answer: { rules: { id: string }[] } };
    answers.get_interest_rule = await tool("get_interest_rule", { rule_id: listed.answer.rules[0].id });
    answers.get_time_off = await tool("get_time_off", { year: "2031" });
    answers.list_investments = await tool("list_investments", { period: "all" });
    answers.get_investment_holdings = await tool("get_investment_holdings", { account_id: user.brokerId });
    answers.get_payroll = await tool("get_payroll");
    answers.get_funds = await tool("get_funds", { period: "all" });
    const firstFund = (answers.get_funds as { answer: { funds: { id: string }[] } }).answer.funds[0].id;
    answers.get_fund = await tool("get_fund", { id: firstFund, period: "all" });
    answers.get_investment = await tool("get_investment", { account_id: user.brokerId, period: "all" });
    // A synced service has no plan (R5d): the tool answers its empty list.
    answers.list_investment_plans = await tool("list_investment_plans", { account_id: user.brokerId });
    answers.get_investment_positions = await tool("get_investment_positions", {
      account_id: user.brokerId,
      period: "all",
    });
    answers.get_investment_activity = await tool("get_investment_activity", {
      account_id: user.brokerId,
      period: "all",
    });
    answers.get_net_worth = await tool("get_net_worth", { months: 3 });
    answers.get_net_worth_daily = await tool("get_net_worth_daily", { from: "2031-10-01", to: "2031-10-03" });
    answers.get_spending_breakdown = await tool("get_spending_breakdown", {
      from: "2031-09-01",
      to: "2031-10-15",
    });
    answers.get_spending_series = await tool("get_spending_series", {
      from: "2031-09-01",
      to: "2031-10-15",
      grain: "month",
    });
    answers.get_fund_valuations = await tool("get_fund_valuations", { id: firstFund, period: "all" });
    answers.get_fund_contributions = await tool("get_fund_contributions", { id: firstFund, period: "all" });
    answers.get_investments_home = await tool("get_investments_home", { period: "all" });
    await expect(repeatable(answers)).toMatchFileSnapshot(join(BASELINES, "contract/mcp.json"));
  });
});
