// modules/transactions/service/pairing-rows.ts — the movements the rules of the giroconti read
// (`giroconti.ts`): all of a person's, or the ones the rules can join to a few.
import { and, asc, between, eq, inArray, isNotNull, isNull, notExists, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Ctx } from "../../../platform/context";
import { getDb } from "../../../platform/db/client";
import { userScoped } from "../../../platform/db/scope";
import type { Cents } from "../../../shared/money";
import { IBAN_DAYS, REPLACEMENT_DAYS } from "../rules";
import { DAY_MS } from "../rules/vocabulary";
import { transactions } from "../schema";

type Who = Pick<Ctx, "userId">;

const pendingRow = alias(transactions, "pending_row");

/**
 * Not a new row that may take the place of a pending one with choices on it: a bank gives the new
 * movement before its pending one goes, and `dropPendingExcept` then hands over the giroconto and
 * its written leg, or frees that leg for the next run. Paired before that, the new row would get a
 * second written leg.
 */
const notReplacingPending = () =>
  or(
    isNotNull(transactions.transferGroupId),
    sql`cardinality(${transactions.locallyEdited}) > 0`,
    notExists(
      getDb()
        .select({ id: pendingRow.id })
        .from(pendingRow)
        .where(
          and(
            eq(pendingRow.userId, transactions.userId),
            eq(pendingRow.accountId, transactions.accountId),
            eq(pendingRow.state, "pending"),
            eq(pendingRow.origin, "provider"),
            isNull(pendingRow.removedUpstreamAt),
            eq(pendingRow.amountCents, transactions.amountCents),
            eq(pendingRow.currency, transactions.currency),
            sql`${pendingRow.createdAt} < ${transactions.createdAt}`,
            sql`cardinality(${pendingRow.locallyEdited}) > 0`,
            sql`abs(extract(epoch from ${pendingRow.occurredAt} - ${transactions.occurredAt})) <= ${REPLACEMENT_DAYS * 86_400}`,
          ),
        ),
    ),
  );

/** The movements that count — not hidden, not gone — as the rules of the giroconti read them. */
export function pairingRows(ctx: Who, only?: SQL) {
  return getDb()
    .select({
      id: transactions.id,
      accountId: transactions.accountId,
      occurredAt: transactions.occurredAt,
      amountCents: transactions.amountCents,
      currency: transactions.currency,
      type: transactions.type,
      origin: transactions.origin,
      transferGroupId: transactions.transferGroupId,
      transferOutside: transactions.transferOutside,
      transferAccountId: transactions.transferAccountId,
      payee: transactions.payee,
      note: transactions.note,
      rawText: transactions.rawText,
      counterpartyIban: transactions.counterpartyIban,
      bankTransactionCode: transactions.bankTransactionCode,
      categoryOrigin: transactions.categoryOrigin,
      locallyEdited: transactions.locallyEdited,
    })
    .from(transactions)
    .where(
      and(
        userScoped(ctx).owns(transactions),
        isNull(transactions.hiddenAt),
        isNull(transactions.removedUpstreamAt),
        notReplacingPending(),
        only,
      ),
    )
    .orderBy(asc(transactions.occurredAt), asc(transactions.id));
}

/**
 * The rows the rules can join to `seeds`: the rules pair the same amount (both signs) or an
 * Investments leg with a movement in another currency near its day, and a pair counts its members;
 * so the seeds, the rows of their amounts, every Investments leg and the rows near one, and the
 * members of their pairs, again until nothing new appears. The plan over these is the plan over all,
 * on them.
 */
export async function rowsAround(ctx: Who, seeds: readonly string[]): Promise<PairingRow[]> {
  const amounts = new Set<Cents>();
  const groups = new Set<string>();
  const legTimes = new Set<number>();
  const window = IBAN_DAYS * DAY_MS;
  for (;;) {
    const rows = await pairingRows(
      ctx,
      or(
        inArray(transactions.id, [...seeds]),
        eq(transactions.origin, "investments"),
        groups.size > 0 ? inArray(transactions.transferGroupId, [...groups]) : undefined,
        amounts.size > 0 ? inArray(transactions.amountCents, [...amounts]) : undefined,
        ...[...legTimes].map((time) =>
          between(transactions.occurredAt, new Date(time - window), new Date(time + window)),
        ),
      ),
    );
    const known = amounts.size + groups.size + legTimes.size;
    for (const row of rows) {
      amounts.add(row.amountCents).add(-row.amountCents);
      if (row.transferGroupId !== null) groups.add(row.transferGroupId);
      if (row.origin === "investments") legTimes.add(row.occurredAt.getTime());
    }
    if (amounts.size + groups.size + legTimes.size === known) return rows;
  }
}

export type PairingRow = Awaited<ReturnType<typeof pairingRows>>[number];
