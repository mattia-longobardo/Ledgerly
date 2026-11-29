import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@domain/platform/db/client";
import { closeDatabase, resetDatabase } from "../../../../../test/db";
import { anAccount, contextFor, newContext } from "../../../../../test/fixtures";
import { authAccounts } from "@domain/platform/auth/schema";

// The MCP server (docs/auth-design.md D6) against the real plugin and database: the RFC 9728
// challenge, the audience, the scope, the protocol round trip and — above all — that a token
// only ever sees its own person's data.

let requestHeaders = new Headers();
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));
vi.mock("next/server", () => ({ after: () => {} }));

const { getAuth, invalidateAuth } = await import("@domain/platform/auth/auth");
const { createApiClient } = await import("../auth/api-clients");
const { resetRateLimits } = await import("@/platform/api/rate-limit");
const { saveBalanceEntry } = await import("@domain/modules/accounts/service");
const { manualService } = await import("../../../../../test/investments");
const { debitFund } = await import("../../../../../test/funds");
const { CONTRACT_ROUTES } = await import("@ledgerly/api-contract");
const { handleMcp } = await import("./handler");
// The tools of the reads, as `app/api/mcp/route.ts` hands them to the server.
const { reads } = await import("@/app/api/v1/[[...route]]/composition");

const ORIGIN = "http://127.0.0.1:3000";
const API = `${ORIGIN}/api/v1`;
const MCP = `${ORIGIN}/api/mcp`;
const PASSWORD = "correct-horse-battery";
const ACCEPT = "application/json, text/event-stream";

function cookiesFrom(headers: Headers): Headers {
  const jar = headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .filter((pair) => !pair.endsWith("="));
  return new Headers({ cookie: jar.join("; ") });
}

/** A signed-in person whose only door is SSO, so no TOTP is owed (as in oauth.itest.ts). */
async function ssoPerson(email = "mcp@example.test"): Promise<{ userId: string; headers: Headers }> {
  const auth = await getAuth();
  const created = await auth.api.createUser({ body: { email, password: PASSWORD, name: "MCP" } });
  const { headers } = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  await getDb()
    .delete(authAccounts)
    .where(and(eq(authAccounts.userId, created.user.id), eq(authAccounts.providerId, "credential")));
  return { userId: created.user.id, headers: cookiesFrom(headers) };
}

async function tokenFor(
  scopes: ("read" | "write" | "imports" | "investments:read")[],
  resource = MCP,
): Promise<string> {
  const minted = await createApiClient({ name: "mcp", scopes });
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

let rpcId = 0;

async function rpc(token: string | null, method: string, params: unknown = {}, httpMethod = "POST") {
  const headers = new Headers({ accept: ACCEPT, "content-type": "application/json" });
  if (token) headers.set("authorization", `Bearer ${token}`);
  return handleMcp(
    new Request(MCP, {
      method: httpMethod,
      headers,
      body:
        httpMethod === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) : undefined,
    }),
    reads,
  );
}

async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
  const response = await rpc(token, "tools/call", { name, arguments: args });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    result: { content: { type: string; text: string }[]; isError?: boolean };
  };
  return { isError: body.result.isError ?? false, text: body.result.content[0].text };
}

beforeEach(async () => {
  await resetDatabase();
  invalidateAuth();
  await resetRateLimits();
  requestHeaders = new Headers();
});

afterAll(closeDatabase);

describe("MCP authorization", () => {
  it("answers 401 with the RFC 9728 challenge without a token", async () => {
    const response = await rpc(null, "initialize");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`,
    );
    expect(response.headers.get("access-control-expose-headers")).toMatch(/WWW-Authenticate/);
  });

  it("refuses a forged token, a token for /api/v1 and a personal access token", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const forged = await rpc("eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ4In0.c2ln", "initialize");
    expect(forged.status).toBe(401);
    expect(forged.headers.get("www-authenticate")).toMatch(
      /^Bearer error="invalid_token", resource_metadata=/,
    );

    const forApi = await tokenFor(["read"], API);
    expect((await rpc(forApi, "initialize")).status).toBe(401);

    expect((await rpc(`pat_abcdefgh.${"A".repeat(43)}`, "initialize")).status).toBe(401);
  });

  it("answers 403 insufficient_scope to a token that cannot read", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const token = await tokenFor(["imports"]);
    const response = await rpc(token, "initialize");
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toMatch(/error="insufficient_scope".*scope="read"/);
  });

  it("answers 405 to GET and DELETE: the server is stateless", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const token = await tokenFor(["read"]);
    for (const method of ["GET", "DELETE"]) {
      const response = await rpc(token, "", {}, method);
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST, OPTIONS");
    }
  });

  it("refuses a body over 1 MB even without a Content-Length (PERS-49 SEC-09)", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const token = await tokenFor(["read"]);
    const chunk = new TextEncoder().encode(" ".repeat(64 * 1024));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"x":"'),
        );
        for (let i = 0; i < 20; i += 1) controller.enqueue(chunk);
        controller.enqueue(new TextEncoder().encode('"}}'));
        controller.close();
      },
    });
    const response = await handleMcp(
      new Request(MCP, {
        method: "POST",
        headers: { accept: ACCEPT, "content-type": "application/json", authorization: `Bearer ${token}` },
        body,
        duplex: "half",
      } as RequestInit),
    );
    expect(response.status).toBe(413);
  });

  it("answers the CORS preflight without a token", async () => {
    const response = await handleMcp(new Request(MCP, { method: "OPTIONS" }));
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-headers")).toMatch(/Authorization/);
  });
});

describe("MCP tools", () => {
  it("initializes without a session and lists the read-only v1 tools", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const token = await tokenFor(["read", "write"]);

    const init = await rpc(token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "itest", version: "1" },
    });
    expect(init.status).toBe(200);
    expect(init.headers.get("mcp-session-id")).toBeNull();
    const initBody = (await init.json()) as { result: { serverInfo: { name: string } } };
    expect(initBody.result.serverInfo.name).toBe("ledgerly");

    const list = await rpc(token, "tools/list");
    const tools = ((await list.json()) as { result: { tools: { name: string; annotations?: unknown }[] } })
      .result.tools;
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "get_account_balances",
      "get_fund",
      "get_fund_contributions",
      "get_fund_valuations",
      "get_funds",
      "get_interest_rule",
      "get_net_worth",
      "get_net_worth_daily",
      "get_payroll",
      "get_payslip",
      "get_preferences",
      "get_profile",
      "get_spending",
      "get_spending_breakdown",
      "get_spending_series",
      "get_summary",
      "get_time_off",
      "list_accounts",
      "list_budgets",
      "list_categories",
      "list_connections",
      "list_funds",
      "list_interest_rules",
      "list_labels",
      "list_pockets",
      "list_subscriptions",
      "list_todo",
      "list_transactions",
    ]);
    for (const tool of tools) expect(tool.annotations).toMatchObject({ readOnlyHint: true });
  });

  it("never gives the IBAN of an account, neither whole nor masked (rewrite plan N4, H45)", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const ctx = contextFor(person.userId);
    const iban = "IT60X0542811101000000123456";
    const { createAccount } = await import("@domain/modules/accounts/service");
    await createAccount(ctx, {
      name: "Savings box",
      type: "savings",
      currency: "EUR",
      color: null,
      reference: "",
      iban,
      purpose: "",
      openedOn: null,
      notes: "",
      openingBalance: null,
    });
    const token = await tokenFor(["read"]);
    for (const tool of ["list_accounts", "get_summary"]) {
      const { text } = await callTool(token, tool);
      expect(text, tool).not.toContain(iban);
      expect(text, tool).not.toContain("3456");
      expect(text.toLowerCase(), tool).not.toContain("iban");
    }
  });

  it("reads the token owner's data and never another person's", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const ctx = contextFor(person.userId);
    const mine = await anAccount(ctx, "Mine");
    await saveBalanceEntry(ctx, mine, { on: "2026-01-15", cents: 123456n, note: "" });
    const stranger = await newContext();
    const theirs = await anAccount(stranger, "Theirs");
    await saveBalanceEntry(stranger, theirs, { on: "2026-01-15", cents: 999n, note: "" });

    const token = await tokenFor(["read"]);

    const accounts = JSON.parse((await callTool(token, "list_accounts")).text) as {
      accounts: { id: string; name: string }[];
    };
    expect(accounts.accounts.map((account) => account.id)).toEqual([mine]);

    const balances = await callTool(token, "get_account_balances", { account_id: mine });
    expect(balances.isError).toBe(false);
    expect(JSON.parse(balances.text).balances[0].balance).toBe("1234.56");

    // Another person's account is not found, not forbidden: its existence is not disclosed.
    const foreign = await callTool(token, "get_account_balances", { account_id: theirs });
    expect(foreign).toEqual({ isError: true, text: "not_found" });

    const transactions = JSON.parse(
      (await callTool(token, "list_transactions", { account_id: theirs })).text,
    );
    expect(transactions.transactions).toEqual([]);

    const summary = JSON.parse((await callTool(token, "get_summary")).text);
    expect(summary).toHaveProperty("netWorth");
    expect(summary.currency).toBe("EUR");

    const budgets = JSON.parse((await callTool(token, "list_budgets", { month: "2026-01" })).text);
    expect(budgets).toMatchObject({ month: "2026-01-01", budgets: [] });
  });

  it("gives a token with only investments:read the investment tools, and their data", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const ctx = contextFor(person.userId);
    const { accountId } = await manualService(ctx, { name: "Directa", category: "broker", currency: "EUR" });
    const token = await tokenFor(["investments:read"]);

    const list = await rpc(token, "tools/list");
    const tools = ((await list.json()) as { result: { tools: { name: string }[] } }).result.tools;
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "get_investment",
      "get_investment_activity",
      "get_investment_holdings",
      "get_investment_positions",
      "get_investments_home",
      "list_investment_plan_runs",
      "list_investment_plans",
      "list_investments",
    ]);

    const listed = JSON.parse((await callTool(token, "list_investments", { period: "all" })).text);
    expect(listed.services.map((service: { accountId: string }) => service.accountId)).toEqual([accountId]);
    const positions = await callTool(token, "get_investment_positions", {
      account_id: accountId,
      period: "all",
    });
    expect(positions.isError).toBe(false);
    expect(JSON.parse(positions.text)).toHaveProperty("open");
    const activity = await callTool(token, "get_investment_activity", { account_id: accountId, page: 1 });
    expect(activity.isError).toBe(false);
    expect(JSON.parse(activity.text)).toHaveProperty("rows");
    const plans = JSON.parse(
      (await callTool(token, "list_investment_plans", { account_id: accountId })).text,
    );
    expect(plans).toMatchObject({ accountId, plans: [] });

    // The ledger's tools need `read`, which `investments:read` does not imply.
    expect((await callTool(token, "list_accounts")).isError).toBe(true);
  });

  it("keeps the investment tools from a token without investments:read", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const ctx = contextFor(person.userId);
    const { accountId } = await manualService(ctx, { name: "Directa", category: "broker", currency: "EUR" });
    const token = await tokenFor(["read"]);
    for (const name of ["get_investment_positions", "get_investment_activity", "list_investment_plan_runs"]) {
      const refused = await callTool(token, name, { account_id: accountId, plan_id: accountId });
      expect(refused.isError, name).toBe(true);
      expect(refused.text, name).not.toContain(accountId);
    }
  });

  it("gives a read token the net worth, spending and fund tools, and their data", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const ctx = contextFor(person.userId);
    const mine = await anAccount(ctx, "Mine");
    await saveBalanceEntry(ctx, mine, { on: "2026-01-15", cents: 123456n, note: "" });
    const fund = await debitFund(ctx, { name: "Fondo", startOn: "2026-01-01" });
    const token = await tokenFor(["read"]);

    const netWorth = await callTool(token, "get_net_worth", { months: 2, include_archived: "false" });
    expect(netWorth.isError).toBe(false);
    expect(JSON.parse(netWorth.text).accounts.map((account: { id: string }) => account.id)).toContain(mine);
    const daily = await callTool(token, "get_net_worth_daily", { from: "2026-01-14", to: "2026-01-15" });
    expect(daily.isError).toBe(false);
    expect(JSON.parse(daily.text).total.at(-1)).toBe("1234.56");
    const range = { from: "2026-01-01", to: "2026-01-31" };
    const breakdown = await callTool(token, "get_spending_breakdown", range);
    expect(breakdown.isError).toBe(false);
    expect(JSON.parse(breakdown.text)).toMatchObject({ groups: [] });
    const series = await callTool(token, "get_spending_series", { ...range, grain: "month" });
    expect(series.isError).toBe(false);
    expect(JSON.parse(series.text)).toHaveProperty("buckets");
    for (const name of ["get_fund_valuations", "get_fund_contributions"]) {
      const answer = await callTool(token, name, { id: fund.id, period: "all" });
      expect(answer.isError, name).toBe(false);
      expect(JSON.parse(answer.text).fundId, name).toBe(fund.id);
    }

    // The allocation is an Investments read: `read` does not open it.
    expect((await callTool(token, "get_investments_home")).isError).toBe(true);
  });

  it("gives get_investments_home to investments:read and the read tools to read only", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const ctx = contextFor(person.userId);
    await manualService(ctx, { name: "Directa", category: "broker", currency: "EUR" });
    const token = await tokenFor(["investments:read"]);
    const home = await callTool(token, "get_investments_home", { period: "all" });
    expect(home.isError).toBe(false);
    expect(JSON.parse(home.text)).toMatchObject({ currency: "EUR" });
    for (const name of [
      "get_net_worth",
      "get_net_worth_daily",
      "get_spending_breakdown",
      "get_spending_series",
      "get_fund_valuations",
      "get_fund_contributions",
    ]) {
      expect((await callTool(token, name, { from: "2026-01-01", to: "2026-01-31" })).isError, name).toBe(
        true,
      );
    }
  });

  it("lends only reads: every tool is a GET route", () => {
    const gets = new Set(CONTRACT_ROUTES.filter((route) => route.method === "GET").map((route) => route.id));
    for (const tool of reads) expect(gets.has(tool.name), tool.name).toBe(true);
  });

  it("rejects arguments outside the schema", async () => {
    const person = await ssoPerson();
    requestHeaders = person.headers;
    const token = await tokenFor(["read"]);
    const bad = await callTool(token, "get_account_balances", { account_id: "not-a-uuid" });
    expect(bad.isError).toBe(true);
  });
});
