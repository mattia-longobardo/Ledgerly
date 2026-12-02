// A fund's voluntary contributions are the movements into its account (PERS-821), against the
// database: no leg of origin `investments`, one contribution per movement, none for the payslip's.
// Synthetic data only: made-up names and amounts.
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Ctx } from "../../platform/context";
import { getDb } from "../../platform/db/client";
import { closeDatabase, resetDatabase } from "../../../../../test/db";
import { anAccount, movement, newContext } from "../../../../../test/fixtures";
import { WALLET_PROVIDER } from "../../../../../test/fixtures/providers";
import { payrollFund, saveDepositRule } from "../../../../../test/funds";
import { listTransactions } from "../transactions/queries";
import { chooseTransferSide, hideTransaction, upsertFromProvider } from "../transactions/service";
import { fundOperations } from "./schema";
import {
  addContribution,
  createFund,
  deleteContribution,
  matchDebits,
  syncFundContributions,
  updateContribution,
} from "./service";

let ctx: Ctx;
let bank: string;

beforeEach(async () => {
  await resetDatabase();
  ctx = await newContext();
  bank = await anAccount(ctx, "Conto corrente");
});
afterAll(closeDatabase);

const all = () => listTransactions(ctx, { includeHidden: true, limit: 100 });
const operationsOf = (fundId: string) =>
  getDb().select().from(fundOperations).where(eq(fundOperations.fundId, fundId));

async function aFund() {
  return createFund(ctx, {
    fund: { name: "Fondo Alfa", provider: "Esempio Previdenza", startOn: "2026-01-01" },
    sources: [],
    fees: [],
  });
}

/** The bank's debit of `payee`, as a source reads it. */
async function bankDebit(payee: string): Promise<string> {
  await upsertFromProvider(ctx, bank, [movement({ amountCents: -100_00n, payee, categoryName: null })], {
    provider: WALLET_PROVIDER,
  });
  return (await listTransactions(ctx, { limit: 10 })).find((row) => row.payee === payee)!.id;
}

describe("a fund's voluntary contributions from its account's movements", () => {
  it("makes the contribution of a giroconto into the fund's account, with no Investments leg", async () => {
    const fund = await aFund();
    const paid = await bankDebit("Versamento");
    await chooseTransferSide(ctx, paid, { kind: "account", accountId: fund.valuationAccountId });

    const rows = await all();
    expect(rows.filter((row) => row.origin === "investments")).toEqual([]);
    const leg = rows.find((row) => row.accountId === fund.valuationAccountId)!;
    expect(leg).toMatchObject({ amountCents: 100_00n, type: "transfer", origin: "manual" });
    const [operation] = await operationsOf(fund.id);
    expect(operation).toMatchObject({
      classification: "voluntary",
      source: "manual",
      operationDate: "2026-03-10",
      workerCents: 100_00n,
      legTransactionId: leg.id,
      transactionId: paid,
    });
    // A second pass changes nothing; the fund's value stays its statements', not the movement's.
    expect(await syncFundContributions(ctx)).toBe(0);
    const points = await getDb().execute(
      sql`select 1 from balance_entries where account_id = ${fund.valuationAccountId} and source = 'movement'`,
    );
    expect(points.rows).toEqual([]);
  });

  it("is not typed in the register, follows its movement, and goes with it", async () => {
    const fund = await aFund();
    await expect(
      addContribution(ctx, fund.id, {
        kind: "voluntary",
        on: "2026-03-10",
        amountCents: 100_00n,
        feeCents: 0n,
      }),
    ).rejects.toMatchObject({ code: "not_editable" });
    const paid = await bankDebit("Versamento");
    await chooseTransferSide(ctx, paid, { kind: "account", accountId: fund.valuationAccountId });
    const [operation] = await operationsOf(fund.id);

    // The fee and the note are the person's; the day and the amount stay the movement's.
    const edited = await updateContribution(ctx, operation.id, {
      kind: "voluntary",
      on: "2026-03-01",
      amountCents: 999_00n,
      feeCents: 1_00n,
      note: "Bonifico",
    });
    expect(edited).toMatchObject({
      operationDate: "2026-03-10",
      workerCents: 100_00n,
      feesCents: 1_00n,
      netCents: 99_00n,
    });
    await expect(deleteContribution(ctx, operation.id)).rejects.toMatchObject({ code: "linked" });

    await hideTransaction(ctx, operation.legTransactionId!);
    expect(await syncFundContributions(ctx)).toBe(1);
    expect(await operationsOf(fund.id)).toEqual([]);
  });

  it("makes the debit a recurring source finds a giroconto into the fund: one contribution", async () => {
    const fund = await aFund();
    const paid = await bankDebit("Fondo Alfa SDD");
    await saveDepositRule(ctx, fund.id, { payeeMatch: "Fondo Alfa", accountId: bank, active: true });
    await matchDebits(ctx);

    const [operation, ...more] = await operationsOf(fund.id);
    expect(more).toEqual([]);
    const leg = (await all()).find((row) => row.accountId === fund.valuationAccountId)!;
    expect(operation).toMatchObject({ transactionId: paid, legTransactionId: leg.id, workerCents: 100_00n });
    expect((await all()).find((row) => row.id === paid)).toMatchObject({ type: "transfer" });
    expect((await matchDebits(ctx)).written).toBe(0);
    expect(await operationsOf(fund.id)).toHaveLength(1);
  });

  it("writes no movement for a contribution from the payslip: it never passes through an account", async () => {
    const fund = await payrollFund(ctx, { name: "Fondo Beta", startOn: "2026-01-01" });
    await addContribution(ctx, fund.id, {
      kind: "payroll",
      on: "2026-04-20",
      workerCents: 50_00n,
      employerCents: 30_00n,
      tfrCents: 70_00n,
      period: { year: 2026, index: 1 },
      feeCents: 0n,
    });
    expect((await all()).filter((row) => row.accountId === fund.valuationAccountId)).toEqual([]);
    expect(await syncFundContributions(ctx)).toBe(0);
  });
});
