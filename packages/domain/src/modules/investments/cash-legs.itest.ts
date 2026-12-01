// The deposits and withdrawals of Investments in the accounts, against the database. A synced
// service's, read by its provider, are giroconti of origin `investments` on its account, paired with
// the bank's movement (PERS-651, PERS-659), once however often the pass runs. A manual portfolio types
// none (PERS-815): its account's movements are its money in and out — a giroconto from the bank writes
// its leg there (PERS-733), its value follows, and no leg of origin `investments` is written.
// Synthetic data only: made-up names and amounts.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createAccount, readingsAt, rebuildDerivedBalances } from "../accounts";
import type { Ctx } from "../../platform/context";
import { getDb } from "../../platform/db/client";
import { saveRates } from "../../platform/fx/service";
import { closeDatabase, resetDatabase } from "../../../../../test/db";
import { anAccount, movement, newContext } from "../../../../../test/fixtures";
import { WALLET_PROVIDER } from "../../../../../test/fixtures/providers";
import { engineService } from "../../../../../test/investments";
import { createManualTransaction } from "../transactions";
import { listTransactions } from "../transactions/queries";
import { upsertFromProvider } from "../transactions/service";
import { serviceMovements } from "./queries/activity-tab";
import {
  createPortfolioWithAccount,
  insertEvent,
  linkAllCashLegs,
  linkCashLegs,
  lockInvestmentAccount,
  recordOperation,
} from "./service";

const DAY = "2026-03-10";
let ctx: Ctx;
let bank: string;
let broker: string;

beforeEach(async () => {
  await resetDatabase();
  ctx = await newContext();
  bank = await anAccount(ctx, "Conto corrente");
  ({ accountId: broker } = await engineService(ctx, { name: "Broker", category: "broker", currency: "EUR" }));
});
afterAll(closeDatabase);

/** The bank's movement of `cents` on `day`, as its source reads it, with no category. */
const readBank = (cents: bigint, day = DAY, payee = "Bonifico") =>
  upsertFromProvider(
    ctx,
    bank,
    [
      movement({
        occurredAt: new Date(`${day}T09:00:00Z`),
        amountCents: cents,
        type: cents < 0n ? "expense" : "income",
        payee,
        categoryName: null,
      }),
    ],
    { provider: WALLET_PROVIDER },
  );

const legsOf = async (accountId: string) =>
  (await listTransactions(ctx, { includeHidden: true, limit: 100 })).filter(
    (row) => row.accountId === accountId && row.origin === "investments",
  );

async function bankRow(payee = "Bonifico") {
  const rows = await listTransactions(ctx, { includeHidden: true, limit: 100 });
  return rows.find((row) => row.accountId === bank && row.payee === payee)!;
}

/** A provider's deposit on `accountId`, as its pass writes it. */
const providerDeposit = (accountId: string, amountCents: bigint) =>
  getDb().transaction(async (trx) => {
    const investment = await lockInvestmentAccount(ctx, accountId, trx);
    await insertEvent(ctx, trx, investment.id, {
      on: DAY,
      occurredAt: new Date(`${DAY}T10:00:00Z`),
      origin: "provider",
      legs: [{ leg: "main", kind: "deposit", amountCents }],
    });
  });

describe("a provider's deposits", () => {
  it("gives a provider's deposit its leg once, however often the pass runs", async () => {
    await readBank(-250_00n);
    await providerDeposit(broker, 250_00n);
    expect(await linkCashLegs(ctx, broker)).toBeGreaterThan(0);
    expect(await linkCashLegs(ctx, broker)).toBe(0);
    const legs = await legsOf(broker);
    expect(legs).toHaveLength(1);
    expect(legs[0].transferGroupId).toBe((await bankRow()).transferGroupId);
  });

  describe("in another currency than the bank's movement (PERS-659)", () => {
    let usdBroker: string;
    beforeEach(async () => {
      ({ accountId: usdBroker } = await engineService(ctx, {
        name: "Broker USD",
        category: "broker",
        currency: "USD",
      }));
      // 1 EUR = 1.10 USD: 500.00 EUR are 550.00 USD.
      await saveRates([{ on: DAY, currency: "USD", eurPerUnit: "0.9090909091" }]);
    });

    it("links a provider's deposit and the history once", async () => {
      await readBank(-500_00n);
      await providerDeposit(usdBroker, 545_00n);
      expect(await linkAllCashLegs(ctx)).toBeGreaterThan(0);
      expect(await linkAllCashLegs(ctx)).toBe(0);
      const legs = await legsOf(usdBroker);
      expect(legs).toHaveLength(1);
      expect(legs[0].transferGroupId).toBe((await bankRow()).transferGroupId);
    });
  });
});

describe("a manual portfolio's money in and out (PERS-815)", () => {
  let portfolio: string;
  beforeEach(async () => {
    ({ accountId: portfolio } = await createPortfolioWithAccount(ctx, {
      name: "Portafoglio",
      currency: "EUR",
      url: null,
    }));
  });

  it("types no deposit: the operation is refused", async () => {
    await expect(
      recordOperation(ctx, portfolio, { kind: "deposit", on: DAY, amountCents: 1_00n } as never),
    ).rejects.toThrow();
  });

  it("is a giroconto from the bank: its leg is the cash, its value follows, no leg of Investments", async () => {
    const { id: cash } = await createAccount(ctx, {
      name: "Contanti",
      type: "savings",
      currency: "EUR",
      openingBalance: { on: "2026-03-01", cents: 2_000_00n },
    });
    await createManualTransaction(ctx, {
      kind: "expense",
      amountCents: 1_000_00n,
      on: DAY,
      accountId: cash,
      categoryId: null,
      transferAccountId: portfolio,
    });
    await rebuildDerivedBalances(ctx, [cash, portfolio], { manualChanged: true });

    expect(await legsOf(portfolio)).toEqual([]);
    const written = (await listTransactions(ctx, { includeHidden: true, limit: 100 })).filter(
      (row) => row.accountId === portfolio,
    );
    expect(written.map((row) => [row.amountCents, row.origin, row.type])).toEqual([
      [1_000_00n, "manual", "transfer"],
    ]);
    // The portfolio's value is its cash, written once: no balance after the movement stands on it.
    expect((await readingsAt(ctx, [portfolio], DAY)).get(portfolio)).toBe(1_000_00n);
    expect((await readingsAt(ctx, [cash], DAY)).get(cash)).toBe(1_000_00n);
    const movements = await serviceMovements(ctx, portfolio, { from: "2026-01-01", to: DAY });
    expect(movements).toMatchObject({ depositsCents: 1_000_00n, withdrawalsCents: 0n });
  });
});
