import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Ctx } from "../../../platform/context";
import { getDb } from "../../../platform/db/client";
import { userScoped } from "../../../platform/db/scope";
import { externalIdsOf, resolveExternal, unlinkEntities } from "../../../platform/integrations/service";
import {
  AUTOMATIC_CATEGORY_ORIGINS,
  type MergeableField,
  PROVIDER_OWNED_FIELDS,
  pairPendingWithBooked,
  type TransactionPatch,
  type UserEdit,
  planUserEdit,
} from "../rules";
import { retypeMovements } from "../macro";
import type { MovementFilings, TransactionsProvider } from "../ports";
import { type Transaction, transactionsByIds } from "../queries";
import { transactionLabels, transactions } from "../schema";
import { rebuildTwinBalances, twinAccountsOf } from "./twins";
import {
  TRANSACTION_ENTITY,
  TransactionError,
  applyPatch,
  parseId,
  parseIds,
  requireOwnCategory,
  requireOwnLabels,
  requireTransaction,
} from "./guards";

/* Local edits */

/**
 * A local edit (spec §7.2). Only category, labels and note may be written: payee, amount and date
 * belong to the provider, and a patch that claims one of them is refused rather than quietly
 * dropped. `planUserEdit` decides what really changed and appends those fields to
 * `locally_edited`, which is what stops the next sync writing them again.
 */
export async function updateTransaction(
  ctx: Pick<Ctx, "userId">,
  id: string,
  patch: TransactionPatch,
): Promise<Transaction> {
  const transactionId = parseId(id);
  if (PROVIDER_OWNED_FIELDS.some((field) => patch[field] !== undefined)) {
    throw new TransactionError("provider_owned");
  }
  const current = await requireTransaction(ctx, transactionId);

  const edit: UserEdit = {};
  if (patch.categoryId !== undefined) edit.categoryId = patch.categoryId;
  if (patch.note !== undefined) edit.note = patch.note;
  if (patch.labelIds !== undefined) edit.labelIds = patch.labelIds.map(parseId);

  if (edit.categoryId !== undefined) await requireOwnCategory(ctx, edit.categoryId);
  // A giroconto has no category: it stops being one first (`chooseTransferSide`, "none").
  if (edit.categoryId != null && current.type === "transfer") throw new TransactionError("invalid");
  if (edit.labelIds !== undefined) await requireOwnLabels(ctx, edit.labelIds);

  const plan = planUserEdit(current, edit);
  if (!plan.changed) return current;

  await getDb().transaction(async (tx) => {
    await applyPatch(tx, ctx, transactionId, plan.patch, plan.locallyEdited);
    await retypeMovements(tx, ctx);
  });
  return requireTransaction(ctx, transactionId);
}

/**
 * Hands fields back to the provider (owner, 2026-09-24): called after a person's edit has been
 * written **to the provider** and accepted there, so the two sides agree again and the field goes on
 * following the provider — a marker left behind would freeze it at this value for good. The only place
 * a `locally_edited` marker is ever removed, and only for fields the provider now holds.
 */
export async function releaseLocalEdits(
  ctx: Pick<Ctx, "userId">,
  id: string,
  fields: readonly MergeableField[],
): Promise<void> {
  const current = await requireTransaction(ctx, parseId(id));
  const kept = current.locallyEdited.filter((field) => !fields.includes(field as MergeableField));
  if (kept.length === current.locallyEdited.length) return;
  await getDb()
    .update(transactions)
    .set({ locallyEdited: kept })
    .where(and(eq(transactions.id, current.id), userScoped(ctx).owns(transactions)));
  await retypeMovements(getDb(), ctx);
}

/**
 * The multiple action of §7.2, "set category", on as many rows as are selected. Each row keeps its
 * own `locally_edited`, so the category is claimed only on the rows it actually changes; the
 * answer is how many of them that was.
 */
export async function setCategory(
  ctx: Pick<Ctx, "userId">,
  ids: readonly string[],
  categoryId: string | null,
): Promise<number> {
  const wanted = parseIds(ids);
  if (wanted.length === 0) return 0;
  const chosen = categoryId === null ? null : parseId(categoryId);
  await requireOwnCategory(ctx, chosen);

  const rows = await transactionsByIds(ctx, wanted);
  const plans = [...rows.values()]
    // A giroconto in the selection keeps no category: it is left as it is.
    .filter((row) => chosen === null || row.type !== "transfer")
    .map((row) => ({ id: row.id, plan: planUserEdit(row, { categoryId: chosen }) }))
    .filter((one) => one.plan.changed);
  if (plans.length === 0) return 0;

  await getDb().transaction(async (tx) => {
    for (const { id, plan } of plans) await applyPatch(tx, ctx, id, plan.patch, plan.locallyEdited);
    await retypeMovements(tx, ctx);
  });
  return plans.length;
}

/* Visibility */

/** Hides one movement (spec §7.2, D10). Never a deletion: the row stays and can be restored. */
export async function hideTransaction(ctx: Pick<Ctx, "userId">, id: string): Promise<void> {
  const transactionId = parseId(id);
  await requireTransaction(ctx, transactionId);
  await hideTransactions(ctx, [transactionId]);
}

/** "Hide" over a selection; already hidden rows keep the moment they were hidden. */
export async function hideTransactions(
  ctx: Pick<Ctx, "userId">,
  ids: readonly string[],
  now: Date = new Date(),
): Promise<number> {
  const wanted = parseIds(ids);
  if (wanted.length === 0) return 0;
  const rows = await getDb()
    .update(transactions)
    .set({ hiddenAt: now })
    .where(
      and(
        inArray(transactions.id, wanted),
        isNull(transactions.hiddenAt),
        userScoped(ctx).owns(transactions),
      ),
    )
    .returning({ id: transactions.id });
  return rows.length;
}

/**
 * "Restore" from the "Show hidden" filter. Only `hidden_at` is cleared: a movement the provider has
 * stopped returning is not something a person can un-disappear, and the next sync that sees it
 * again is what clears `removed_upstream_at`.
 */
export async function restoreTransactions(ctx: Pick<Ctx, "userId">, ids: readonly string[]): Promise<number> {
  const wanted = parseIds(ids);
  if (wanted.length === 0) return 0;
  const rows = await getDb()
    .update(transactions)
    .set({ hiddenAt: null })
    .where(
      and(
        inArray(transactions.id, wanted),
        isNotNull(transactions.hiddenAt),
        userScoped(ctx).owns(transactions),
      ),
    )
    .returning({ id: transactions.id });
  return rows.length;
}

/**
 * Deletes rows for good, and unpairs the other leg of any transfer they were half of. The rows'
 * labels go with them; a subscription charge or a fund deposit that pointed at one keeps its data
 * and loses the link (`on delete set null`).
 */
async function deleteRows(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  ids: readonly string[],
  condition: ReturnType<typeof isNotNull>,
) {
  if (ids.length === 0) return [];
  // Their written legs go with them (`twin_of` cascades): those accounts' balances change too.
  const twinAccounts = await twinAccountsOf(ctx, ids);
  const deletedIds = await getDb().transaction(async (tx) => {
    const deleted = await tx
      .delete(transactions)
      .where(and(inArray(transactions.id, [...ids]), condition, userScoped(ctx).owns(transactions)))
      .returning({ id: transactions.id, transferGroupId: transactions.transferGroupId });
    const touched = [
      ...new Set(deleted.flatMap((row) => (row.transferGroupId ? [row.transferGroupId] : []))),
    ];
    const left =
      touched.length === 0
        ? []
        : await tx
            .select({ group: transactions.transferGroupId })
            .from(transactions)
            .where(and(inArray(transactions.transferGroupId, touched), userScoped(ctx).owns(transactions)));
    // A group that still has two legs holds: the deleted row's leg may already be paired anew (PERS-744).
    const groups = touched.filter((group) => left.filter((row) => row.group === group).length < 2);
    if (groups.length > 0) {
      await tx
        .update(transactions)
        .set({ transferGroupId: null })
        .where(and(inArray(transactions.transferGroupId, groups), userScoped(ctx).owns(transactions)));
    }
    return deleted.map((row) => row.id);
  });
  await rebuildTwinBalances(ctx, twinAccounts);
  return deletedIds;
}

/**
 * "Delete" on a hidden movement: it is removed for good. A provider's movement keeps its link,
 * which tells the next sync not to bring it back (`upsertFromProvider`); only hidden rows can be
 * deleted, so nothing leaves the totals without having been hidden first.
 */
export async function deleteHiddenTransactions(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  ids: readonly string[],
): Promise<number> {
  const wanted = parseIds(ids);
  // The leg of an Investments operation goes with its operation only (PERS-651).
  const deletable = and(isNotNull(transactions.hiddenAt), ne(transactions.origin, "investments"))!;
  return (await deleteRows(ctx, wanted, deletable)).length;
}

/**
 * A source's pending movements of one account that its last complete reading did not give again
 * (booked meanwhile, under another id, or cancelled) are deleted with their links: a pending
 * movement is not a fact, and the booked one replaces it. Every day counts, not only the days the
 * reading asked for: a pending movement older than them would otherwise stay beside its booked one.
 */
export async function dropPendingExcept(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  target: { accountId: string; provider: string },
  kept: readonly string[],
  filings?: MovementFilings,
): Promise<number> {
  const stay = new Set((await resolveExternal(ctx, target.provider, TRANSACTION_ENTITY, [...kept])).values());
  const pending = await getDb()
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, target.accountId),
        eq(transactions.origin, "provider"),
        eq(transactions.state, "pending"),
        userScoped(ctx).owns(transactions),
      ),
    )
    .orderBy(asc(transactions.id));
  // Only this source's own rows: another source of the account answers for its own.
  const own = await externalIdsOf(
    ctx,
    target.provider,
    TRANSACTION_ENTITY,
    pending.map((row) => row.id),
  );
  const ids = [...own.keys()].filter((id) => !stay.has(id));
  if (ids.length === 0) return 0;
  await carryToBooked(ctx, target.accountId, ids, filings);
  // Their written legs stay, as legs kept by hand: the booked movement pairs with them (as in
  // `purgeRemovedUpstream`).
  await getDb()
    .update(transactions)
    .set({ twinOf: null })
    .where(and(inArray(transactions.twinOf, ids), userScoped(ctx).owns(transactions)));
  const deleted = await deleteRows(ctx, ids, eq(transactions.state, "pending"));
  if (deleted.length > 0) await unlinkEntities(ctx, target.provider, TRANSACTION_ENTITY, deleted);
  return deleted.length;
}

/**
 * What a person gave a pending movement goes to the booked one that takes its place (PERS-956):
 * category (with its origin and reason), note, labels, visibility, pocket, a type chosen by hand
 * (with its giroconto and written leg) and the `locally_edited` markers. Only to a booked row
 * nobody has touched: one with a person's own choice keeps it.
 */
async function carryToBooked(
  ctx: Pick<Ctx, "userId">,
  accountId: string,
  pendingIds: readonly string[],
  filings?: MovementFilings,
): Promise<void> {
  const pending = await getDb()
    .select()
    .from(transactions)
    .where(and(inArray(transactions.id, [...pendingIds]), userScoped(ctx).owns(transactions)));
  const labelled = new Set(
    (
      await getDb()
        .select({ id: transactionLabels.transactionId })
        .from(transactionLabels)
        .where(inArray(transactionLabels.transactionId, [...pendingIds]))
    ).map((row) => row.id),
  );
  const filed = (await filings?.filed(ctx, pendingIds)) ?? new Set<string>();
  // Nothing of a person's on it: the cascade gives the booked row its category anyway.
  const chosen = pending.filter(
    (row) =>
      row.categoryOrigin !== null ||
      row.locallyEdited.length > 0 ||
      row.hiddenAt !== null ||
      labelled.has(row.id) ||
      filed.has(row.id),
  );
  if (chosen.length === 0) return;
  const candidates = await untouchedBooked(ctx, accountId, chosen);
  // A booked row already filed is a person's choice too.
  const taken =
    (await filings?.filed(
      ctx,
      candidates.map((row) => row.id),
    )) ?? new Set<string>();
  const booked = candidates.filter((row) => !taken.has(row.id));
  const pairs = pairPendingWithBooked(chosen, booked);
  if (pairs.size === 0) return;
  const byId = new Map(chosen.map((row) => [row.id, row]));
  await getDb().transaction(async (trx) => {
    for (const [fromId, toId] of pairs) {
      await trx
        .update(transactions)
        .set(carriedColumns(byId.get(fromId)!))
        .where(and(eq(transactions.id, toId), userScoped(ctx).owns(transactions)));
      if (labelled.has(fromId)) {
        await trx.execute(sql`
          insert into transaction_labels (user_id, transaction_id, label_id)
          select user_id, ${toId}, label_id from transaction_labels where transaction_id = ${fromId}
          on conflict do nothing`);
      }
      // The leg written for a giroconto chosen by hand follows its movement (cleared otherwise).
      await trx
        .update(transactions)
        .set({ twinOf: toId })
        .where(and(eq(transactions.twinOf, fromId), userScoped(ctx).owns(transactions)));
    }
  });
  await filings?.move(ctx, pairs);
}

/** The booked rows of an account written after `pending` that nobody has touched, of their amounts. */
async function untouchedBooked(
  ctx: Pick<Ctx, "userId">,
  accountId: string,
  pending: readonly (typeof transactions.$inferSelect)[],
) {
  const since = new Date(Math.min(...pending.map((row) => row.createdAt.getTime())));
  return getDb()
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.accountId, accountId),
        eq(transactions.origin, "provider"),
        eq(transactions.state, "cleared"),
        inArray(transactions.type, ["income", "expense"]),
        inArray(transactions.amountCents, [...new Set(pending.map((row) => row.amountCents))]),
        gt(transactions.createdAt, since),
        sql`cardinality(${transactions.locallyEdited}) = 0`,
        or(
          isNull(transactions.categoryOrigin),
          inArray(transactions.categoryOrigin, [...AUTOMATIC_CATEGORY_ORIGINS]),
        ),
        userScoped(ctx).owns(transactions),
      ),
    );
}

/** The columns of a pending row that are a person's (or the cascade's), for the booked one. */
function carriedColumns(from: typeof transactions.$inferSelect) {
  return {
    categoryId: from.categoryId,
    categoryOrigin: from.categoryOrigin,
    categoryConfidence: from.categoryConfidence,
    categoryModelVersion: from.categoryModelVersion,
    suggestedCategoryId: from.suggestedCategoryId,
    categoryReason: from.categoryReason,
    categoryReasonParams: from.categoryReasonParams,
    categoryRuleId: from.categoryRuleId,
    categoryKey: from.categoryKey,
    ...(from.locallyEdited.includes("note") ? { note: from.note } : {}),
    ...(from.hiddenAt === null ? {} : { hiddenAt: from.hiddenAt }),
    ...(from.locallyEdited.includes("type")
      ? {
          type: from.type,
          transferOutside: from.transferOutside,
          transferAccountId: from.transferAccountId,
          transferGroupId: from.transferGroupId,
        }
      : {}),
    locallyEdited: from.locallyEdited,
  };
}

/**
 * The movements the provider no longer returns are deleted, with their links: if the provider
 * ever sends one again it comes back as new, since it exists again. The rows go first, so a
 * failure in between leaves a link with no row — a movement skipped — rather than a row the next
 * sync would import a second time.
 */
export async function purgeRemovedUpstream(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  source: Pick<TransactionsProvider, "provider">,
): Promise<number> {
  const gone = await getDb()
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(isNotNull(transactions.removedUpstreamAt), userScoped(ctx).owns(transactions)))
    .orderBy(asc(transactions.id));
  const ids = gone.map((row) => row.id);
  // Their written legs stay as legs kept by hand, as before PERS-733: the source may have only
  // replaced the movement with a new id (pending → booked), and the leg pairs with that one.
  // Outside the delete's transaction: a failure in between leaves the legs detached, the wanted end state.
  if (ids.length > 0) {
    await getDb()
      .update(transactions)
      .set({ twinOf: null })
      .where(and(inArray(transactions.twinOf, ids), userScoped(ctx).owns(transactions)));
  }
  const deleted = await deleteRows(ctx, ids, isNotNull(transactions.removedUpstreamAt));
  if (deleted.length > 0) await unlinkEntities(ctx, source.provider, TRANSACTION_ENTITY, deleted);
  return deleted.length;
}

/**
 * Stamps the movements the provider stopped returning (spec §7.2): what `planUpstreamRemovals`
 * names on the pass that noticed. A row already stamped keeps its original moment, so calling this again
 * with the same ids writes nothing.
 */
export async function markRemovedUpstream(
  ctx: Pick<Ctx, "userId">,
  ids: string[],
  now: Date = new Date(),
): Promise<void> {
  const wanted = parseIds(ids);
  if (wanted.length === 0) return;
  await getDb()
    .update(transactions)
    .set({ removedUpstreamAt: now })
    .where(
      and(
        inArray(transactions.id, wanted),
        isNull(transactions.removedUpstreamAt),
        userScoped(ctx).owns(transactions),
      ),
    );
}

/** The other half: the provider is sending these again, so they count once more. */
export async function clearRemovedUpstream(
  ctx: Pick<Ctx, "userId">,
  ids: readonly string[],
): Promise<number> {
  const wanted = parseIds(ids);
  if (wanted.length === 0) return 0;
  const rows = await getDb()
    .update(transactions)
    .set({ removedUpstreamAt: null })
    .where(
      and(
        inArray(transactions.id, wanted),
        isNotNull(transactions.removedUpstreamAt),
        userScoped(ctx).owns(transactions),
      ),
    )
    .returning({ id: transactions.id });
  return rows.length;
}
