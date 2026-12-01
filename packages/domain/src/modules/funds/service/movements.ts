// Funds · the voluntary contributions are the money into the fund's account (PERS-821,
// docs/design/investments-cash-movements.md §7): a giroconto from a bank (its leg written there by
// transactions, PERS-733), one written by hand, an income. Each such movement is one `voluntary`
// operation that follows it — day and amount — and goes when it goes; the person gives its fee and
// its note. A contribution from the payslip never passes through an account: it stays typed.
import { and, asc, eq, inArray, isNotNull, like, or } from "drizzle-orm";
import type { Ctx } from "../../../platform/context";
import { getDb } from "../../../platform/db/client";
import { userScoped } from "../../../platform/db/scope";
import type { CivilDate } from "../../../shared/dates";
import type { Cents } from "../../../shared/money";
import { type AccountInflow, inflowsByAccount } from "../../transactions/queries";
import { contributionFee } from "../fees";
import { fundOperations, funds } from "../schema";
import type { FundFee } from "./model";
import { feesOf } from "./reads";

/** The key of an operation made from a movement: one per movement. */
const MOVEMENT_KEY = "movement:";

/** A voluntary operation as the sync reads it. */
export interface HeldContribution {
  id: string;
  fundId: string;
  on: CivilDate;
  workerCents: Cents;
  feesCents: Cents;
  originKey: string;
  transactionId: string | null;
  legTransactionId: string | null;
}

interface FundOfAccount {
  id: string;
  accountId: string;
}

/** What the movements ask of the operations: each list is written as it is. */
interface ContributionChanges {
  insert: { fundId: string; inflow: AccountInflow; transactionId: string | null; feeCents: Cents | null }[];
  /** The operation follows its movement: day and amount, its fee no larger than the amount. */
  update: { id: string; on: CivilDate; workerCents: Cents; feesCents: Cents; legTransactionId: string }[];
  remove: string[];
}

/** The operation follows its movement: its day and amount, and a fee no larger than the amount. */
function followed(
  own: HeldContribution,
  inflow: AccountInflow,
): ContributionChanges["update"][number] | null {
  const feesCents = own.feesCents <= inflow.cents ? own.feesCents : 0n;
  const same =
    own.legTransactionId === inflow.id &&
    own.on === inflow.on &&
    own.workerCents === inflow.cents &&
    own.feesCents === feesCents;
  return same
    ? null
    : { id: own.id, on: inflow.on, workerCents: inflow.cents, feesCents, legTransactionId: inflow.id };
}

/** Held by its movement, or kept by nothing but that movement: it goes when the movement does. */
const followsOne = (held: HeldContribution) =>
  held.legTransactionId !== null || held.originKey.startsWith(MOVEMENT_KEY);

/**
 * The operations the movements into the funds' accounts ask for (pure). An operation holds its
 * movement by `legTransactionId`; one the debits job wrote for a bank movement (`transactionId`)
 * takes the leg that movement has on the fund's account; any other movement makes a new one. An
 * operation whose movement is no money in any more goes, and so does one made from a movement that
 * was deleted (its key says so). The others — the payslip, an operation typed before — stay.
 */
export function contributionChanges(
  fundsOfAccounts: readonly FundOfAccount[],
  inflows: readonly AccountInflow[],
  held: readonly HeldContribution[],
  feeOf: (fundId: string, inflow: AccountInflow) => Cents | null,
): ContributionChanges {
  const fundOf = new Map(fundsOfAccounts.map((fund) => [fund.accountId, fund.id]));
  const byLeg = new Map(
    held.flatMap((one) => (one.legTransactionId === null ? [] : [[one.legTransactionId, one]])),
  );
  const waiting = held.filter((one) => one.legTransactionId === null && one.transactionId !== null);
  const paidBy = new Set(held.flatMap((one) => (one.transactionId === null ? [] : [one.transactionId])));
  const changes: ContributionChanges = { insert: [], update: [], remove: [] };
  const kept = new Set<string>();
  for (const inflow of inflows) {
    const fundId = fundOf.get(inflow.accountId);
    if (fundId === undefined) continue;
    const own =
      byLeg.get(inflow.id) ??
      waiting.find(
        (one) => one.fundId === fundId && one.transactionId === inflow.partnerId && !kept.has(one.id),
      );
    if (own === undefined) {
      const partner = inflow.partnerId !== null && !paidBy.has(inflow.partnerId) ? inflow.partnerId : null;
      changes.insert.push({ fundId, inflow, transactionId: partner, feeCents: feeOf(fundId, inflow) });
      continue;
    }
    kept.add(own.id);
    const update = followed(own, inflow);
    if (update !== null) changes.update.push(update);
  }
  changes.remove = held.filter((one) => !kept.has(one.id) && followsOne(one)).map((one) => one.id);
  return changes;
}

/** The open funds valued on `accountIds` (all, when undefined). */
function openFunds(ctx: Pick<Ctx, "userId">, accountIds: readonly string[] | undefined) {
  return getDb()
    .select({ id: funds.id, accountId: funds.valuationAccountId })
    .from(funds)
    .where(
      and(
        userScoped(ctx).owns(funds),
        eq(funds.state, "active"),
        accountIds === undefined ? undefined : inArray(funds.valuationAccountId, [...accountIds]),
      ),
    )
    .orderBy(asc(funds.id));
}

/** The voluntary operations a movement may hold: by its leg, by the bank movement, or by its key. */
function heldContributions(
  ctx: Pick<Ctx, "userId">,
  fundIds: readonly string[],
): Promise<HeldContribution[]> {
  return getDb()
    .select({
      id: fundOperations.id,
      fundId: fundOperations.fundId,
      on: fundOperations.operationDate,
      workerCents: fundOperations.workerCents,
      feesCents: fundOperations.feesCents,
      originKey: fundOperations.originKey,
      transactionId: fundOperations.transactionId,
      legTransactionId: fundOperations.legTransactionId,
    })
    .from(fundOperations)
    .where(
      and(
        userScoped(ctx).owns(fundOperations),
        inArray(fundOperations.fundId, [...fundIds]),
        eq(fundOperations.classification, "voluntary"),
        or(
          isNotNull(fundOperations.legTransactionId),
          isNotNull(fundOperations.transactionId),
          like(fundOperations.originKey, `${MOVEMENT_KEY}%`),
        ),
      ),
    )
    .orderBy(asc(fundOperations.operationDate), asc(fundOperations.id));
}

/** Writes the changes in one transaction. */
async function writeChanges(ctx: Pick<Ctx, "userId">, changes: ContributionChanges): Promise<void> {
  await getDb().transaction(async (trx) => {
    if (changes.remove.length > 0) {
      await trx
        .delete(fundOperations)
        .where(and(inArray(fundOperations.id, changes.remove), userScoped(ctx).owns(fundOperations)));
    }
    for (const one of changes.update) {
      await trx
        .update(fundOperations)
        .set({
          operationDate: one.on,
          workerCents: one.workerCents,
          feesCents: one.feesCents,
          netCents: one.workerCents - one.feesCents,
          legTransactionId: one.legTransactionId,
        })
        .where(and(eq(fundOperations.id, one.id), userScoped(ctx).owns(fundOperations)));
    }
    if (changes.insert.length === 0) return;
    await trx.insert(fundOperations).values(
      changes.insert.map(({ fundId, inflow, transactionId, feeCents }) =>
        userScoped(ctx).stamp({
          fundId,
          originKey: `${MOVEMENT_KEY}${inflow.id}`,
          originalType: "voluntary",
          classification: "voluntary" as const,
          originalState: null,
          operationDate: inflow.on,
          workerCents: inflow.cents,
          feesCents: feeCents ?? 0n,
          feesUnknown: feeCents === null,
          netCents: inflow.cents - (feeCents ?? 0n),
          transactionId,
          legTransactionId: inflow.id,
          // A giroconto the person made is a one-off; the debits job's own stay `rule`, the plan at work.
          source: "manual" as const,
        }),
      ),
    );
  });
}

/**
 * The voluntary operations of the open funds valued on `accountIds` (all, when undefined) in line
 * with the money into their accounts. A second run changes nothing. Returns the operations written.
 */
export async function syncFundContributions(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  accountIds?: readonly string[],
): Promise<number> {
  const open = await openFunds(ctx, accountIds);
  if (open.length === 0) return 0;
  const fundIds = open.map((fund) => fund.id);
  const [inflows, held, fees] = await Promise.all([
    inflowsByAccount(
      ctx,
      open.map((fund) => fund.accountId),
    ),
    heldContributions(ctx, fundIds),
    feesOf(ctx, fundIds),
  ]);
  const feeOf = (fundId: string, inflow: AccountInflow) =>
    contributionFee(
      fees.filter((fee: FundFee) => fee.fundId === fundId),
      { on: inflow.on, chargedCents: inflow.cents, sourceId: null },
    );
  const changes = contributionChanges(open, inflows, held, feeOf);
  const written = changes.insert.length + changes.update.length + changes.remove.length;
  if (written > 0) await writeChanges(ctx, changes);
  return written;
}
