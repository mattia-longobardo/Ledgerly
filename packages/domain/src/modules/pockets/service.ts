import { and, asc, eq, inArray, isNotNull, lt, lte, ne } from "drizzle-orm";
import { requireOpenAccount, isFutureDate } from "../accounts";
import { type MovementFilings, transactionsByIds } from "../transactions";
import type { Ctx } from "../../platform/context";
import { addDays, type CivilDate, type MonthKey, monthKey, today } from "../../shared/dates";
import { getDb } from "../../platform/db/client";
import { hasPgError, UNIQUE_VIOLATION } from "../../platform/db/errors";
import { userScoped } from "../../platform/db/scope";
import type { Cents } from "../../shared/money";
import {
  accrualOn,
  moveSchema,
  PLANNED_GRACE_DAYS,
  type PocketInput,
  pocketInputSchema,
  plannedSchema,
} from "./rules";
import { pocketExpenseLinks, pocketMovements, pocketPlannedExpenses, pockets } from "./schema";

export type Pocket = typeof pockets.$inferSelect;
export type PocketMovement = typeof pocketMovements.$inferSelect;

type PocketErrorCode =
  | "not_found"
  | "invalid_account"
  | "duplicate_name"
  | "archived"
  | "future_date"
  | "past_date"
  | "backed"
  | "not_expense"
  | "already_linked";

export class PocketError extends Error {
  constructor(readonly code: PocketErrorCode) {
    super(code);
    this.name = "PocketError";
  }
}

async function requirePocket(ctx: Pick<Ctx, "userId">, id: string): Promise<Pocket> {
  const [row] = await getDb()
    .select()
    .from(pockets)
    .where(and(eq(pockets.id, id), userScoped(ctx).owns(pockets)));
  if (!row) throw new PocketError("not_found");
  return row;
}

/** A pocket rests only on one of this user's own accounts, and not on an archived one. */
async function requireBackingAccount(ctx: Pick<Ctx, "userId">, id: string | null): Promise<void> {
  if (id === null) return;
  await requireOpenAccount(ctx, id, () => new PocketError("invalid_account"));
}

function duplicateName<T>(write: Promise<T>): Promise<T> {
  return write.catch((error: unknown) => {
    if (hasPgError(error, UNIQUE_VIOLATION, "pockets_user_name_uq")) throw new PocketError("duplicate_name");
    throw error;
  });
}

/**
 * The month's `accrual` for every active pocket with a monthly amount whose start month has come
 * (spec §7.4), or only for `pocketIds`. Idempotent by construction: the database holds one accrual
 * per pocket and month (`pocket_movements_accrual_uq`), and a second call finds the slot taken.
 * No arrears: a start month in the past does not write the months before `month`, and a paused
 * pocket gets nothing for the months it was paused (plan F3 §3.4.9).
 *
 * The accrual lands on the pocket's day of the month (R5a, D6); with `upTo`, only the pockets whose
 * day has come by then. One accrual per pocket and month, whatever its day
 * (`pocket_movements_accrual_month_uq`): a day changed after the month's accrual writes no second.
 */
export async function accrueMonth(
  ctx: Pick<Ctx, "userId">,
  month: MonthKey,
  pocketIds?: readonly string[],
  upTo?: CivilDate,
): Promise<{ written: number }> {
  const found = await getDb()
    .select({ id: pockets.id, monthlyCents: pockets.monthlyCents, accrualDay: pockets.accrualDay })
    .from(pockets)
    .where(
      and(
        userScoped(ctx).owns(pockets),
        eq(pockets.state, "active"),
        isNotNull(pockets.monthlyCents),
        lte(pockets.startMonth, month),
        pocketIds === undefined ? undefined : inArray(pockets.id, [...pocketIds]),
      ),
    );
  const due = found
    .map((pocket) => ({ ...pocket, on: accrualOn(month, pocket.accrualDay) }))
    .filter((pocket) => upTo === undefined || pocket.on <= upTo);
  if (due.length === 0) return { written: 0 };
  const written = await getDb()
    .insert(pocketMovements)
    .values(
      due.map((pocket) =>
        userScoped(ctx).stamp({
          pocketId: pocket.id,
          kind: "accrual" as const,
          amountCents: pocket.monthlyCents as Cents,
          on: pocket.on,
        }),
      ),
    )
    // The month's accrual already there, on whatever day: nothing (the indexes of `schema.ts`).
    .onConflictDoNothing()
    .returning({ id: pocketMovements.id });
  return { written: written.length };
}

/**
 * A new pocket. One whose start month has already come accrues the current month at once, rather
 * than sitting empty until the 1st (plan F3 §3.4.9).
 */
export async function createPocket(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  input: PocketInput,
): Promise<Pocket> {
  const parsed = pocketInputSchema.parse(input);
  await requireBackingAccount(ctx, parsed.backingAccountId);
  const [row] = await duplicateName(
    getDb().insert(pockets).values(userScoped(ctx).stamp(parsed)).returning(),
  );
  await accrueMonth(ctx, monthKey(today(ctx.timeZone)), [row.id], today(ctx.timeZone));
  return row;
}

export async function updatePocket(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  id: string,
  input: PocketInput,
): Promise<Pocket> {
  const current = await requirePocket(ctx, id);
  const parsed = pocketInputSchema.parse(input);
  if (parsed.backingAccountId !== current.backingAccountId) {
    await requireBackingAccount(ctx, parsed.backingAccountId);
  }
  const [row] = await duplicateName(
    getDb()
      .update(pockets)
      .set(parsed)
      .where(and(eq(pockets.id, id), userScoped(ctx).owns(pockets)))
      .returning(),
  );
  // A monthly amount set, or a start month moved to now, on an active pocket: this month too.
  await accrueMonth(ctx, monthKey(today(ctx.timeZone)), [row.id], today(ctx.timeZone));
  return row;
}

/**
 * Pause, resume, archive or restore. Resuming (or restoring) an active pocket accrues the current
 * month if it has none yet; the months in between stay without one.
 */
export async function setPocketState(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  id: string,
  state: "active" | "paused" | "archived",
): Promise<void> {
  await requirePocket(ctx, id);
  await getDb()
    .update(pockets)
    .set({ state, archivedAt: state === "archived" ? new Date() : null })
    .where(and(eq(pockets.id, id), userScoped(ctx).owns(pockets)));
  if (state === "active") await accrueMonth(ctx, monthKey(today(ctx.timeZone)), [id], today(ctx.timeZone));
}

/** "Add to pocket" (spec §7.4): a positive `deposit`. No money moves. */
export async function addToPocket(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  id: string,
  input: { cents: Cents; on: string; reason?: string | null },
): Promise<void> {
  const parsed = moveSchema.parse(input);
  const pocket = await requirePocket(ctx, id);
  if (pocket.state === "archived") throw new PocketError("archived");
  if (isFutureDate(parsed.on, today(ctx.timeZone))) throw new PocketError("future_date");
  await getDb()
    .insert(pocketMovements)
    .values(
      userScoped(ctx).stamp({
        pocketId: id,
        kind: "deposit" as const,
        amountCents: parsed.cents,
        on: parsed.on,
        reason: parsed.reason,
      }),
    );
}

/**
 * Files an expense under a standalone pocket. A pocket on an account takes its account's expenses
 * on its own, so it refuses links (`backed`); an expense of an account some open pocket rests on is
 * counted there already (`backed` too). Only a visible `expense` qualifies — never a giroconto or an
 * income — and one pocket per expense (`already_linked`).
 */
export async function linkExpense(
  ctx: Pick<Ctx, "userId">,
  pocketId: string,
  transactionId: string,
): Promise<void> {
  const pocket = await requirePocket(ctx, pocketId);
  if (pocket.state === "archived") throw new PocketError("archived");
  if (pocket.backingAccountId !== null) throw new PocketError("backed");
  const movement = (await transactionsByIds(ctx, [transactionId])).get(transactionId);
  if (
    !movement ||
    movement.type !== "expense" ||
    movement.amountCents >= 0n ||
    movement.hiddenAt !== null ||
    movement.removedUpstreamAt !== null
  ) {
    throw new PocketError("not_expense");
  }
  const [backing] = await getDb()
    .select({ id: pockets.id })
    .from(pockets)
    .where(
      and(
        userScoped(ctx).owns(pockets),
        eq(pockets.backingAccountId, movement.accountId),
        ne(pockets.state, "archived"),
      ),
    )
    .limit(1);
  if (backing) throw new PocketError("backed");
  await getDb()
    .insert(pocketExpenseLinks)
    .values(userScoped(ctx).stamp({ pocketId, transactionId }))
    .catch((error: unknown) => {
      if (hasPgError(error, UNIQUE_VIOLATION, "pocket_expense_links_transaction_uq")) {
        throw new PocketError("already_linked");
      }
      throw error;
    });
}

/**
 * The adapter of the port `MovementFilings` of transactions (PERS-957): an expense filed under a
 * pocket while pending stays filed once booked, unless the booked one is filed already.
 */
export const pocketFilingsOfMovements: MovementFilings = {
  async filed(ctx, ids) {
    if (ids.length === 0) return new Set();
    const rows = await getDb()
      .select({ id: pocketExpenseLinks.transactionId })
      .from(pocketExpenseLinks)
      .where(
        and(userScoped(ctx).owns(pocketExpenseLinks), inArray(pocketExpenseLinks.transactionId, [...ids])),
      );
    return new Set(rows.map((row) => row.id));
  },
  async move(ctx, pairs) {
    for (const [fromId, toId] of pairs) {
      const [link] = await getDb()
        .select({ pocketId: pocketExpenseLinks.pocketId })
        .from(pocketExpenseLinks)
        .where(and(userScoped(ctx).owns(pocketExpenseLinks), eq(pocketExpenseLinks.transactionId, fromId)));
      if (!link) continue;
      await getDb()
        .insert(pocketExpenseLinks)
        .values(userScoped(ctx).stamp({ pocketId: link.pocketId, transactionId: toId }))
        .onConflictDoNothing();
    }
  },
};

/** Takes an expense back out of a standalone pocket. */
export async function unlinkExpense(
  ctx: Pick<Ctx, "userId">,
  pocketId: string,
  transactionId: string,
): Promise<void> {
  const removed = await getDb()
    .delete(pocketExpenseLinks)
    .where(
      and(
        userScoped(ctx).owns(pocketExpenseLinks),
        eq(pocketExpenseLinks.pocketId, pocketId),
        eq(pocketExpenseLinks.transactionId, transactionId),
      ),
    )
    .returning({ id: pocketExpenseLinks.id });
  if (removed.length === 0) throw new PocketError("not_found");
}

/** An expense expected on a day to come: today or later, never in the past. */
export async function addPlannedExpense(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  pocketId: string,
  input: { cents: Cents; dueOn: string; description: string },
): Promise<void> {
  const parsed = plannedSchema.parse(input);
  const pocket = await requirePocket(ctx, pocketId);
  if (pocket.state === "archived") throw new PocketError("archived");
  if (parsed.dueOn < today(ctx.timeZone)) throw new PocketError("past_date");
  await getDb()
    .insert(pocketPlannedExpenses)
    .values(
      userScoped(ctx).stamp({
        pocketId,
        description: parsed.description,
        amountCents: parsed.cents,
        dueOn: parsed.dueOn,
      }),
    );
}

export async function removePlannedExpense(ctx: Pick<Ctx, "userId">, id: string): Promise<void> {
  const removed = await getDb()
    .delete(pocketPlannedExpenses)
    .where(and(eq(pocketPlannedExpenses.id, id), userScoped(ctx).owns(pocketPlannedExpenses)))
    .returning({ id: pocketPlannedExpenses.id });
  if (removed.length === 0) throw new PocketError("not_found");
}

/** The planned expenses more than a week past their day: what the daily job drops. */
export async function purgeExpiredPlanned(ctx: Pick<Ctx, "userId">, todayOn: CivilDate): Promise<number> {
  const removed = await getDb()
    .delete(pocketPlannedExpenses)
    .where(
      and(
        userScoped(ctx).owns(pocketPlannedExpenses),
        lt(pocketPlannedExpenses.dueOn, addDays(todayOn, -PLANNED_GRACE_DAYS)),
      ),
    )
    .returning({ id: pocketPlannedExpenses.id });
  return removed.length;
}

// ——— What rests on an account (PERS-419) ——————————————————————————————————————————————————————
// The deletion of an account lists these and moves each to another account first: the foreign key
// is `on delete no action`, so one left behind makes the deletion refuse.

/** The pockets an account backs, whatever their state. */
export async function pocketsToMove(
  ctx: Pick<Ctx, "userId">,
  accountId: string,
): Promise<{ id: string; name: string }[]> {
  return getDb()
    .select({ id: pockets.id, name: pockets.name })
    .from(pockets)
    .where(and(userScoped(ctx).owns(pockets), eq(pockets.backingAccountId, accountId)))
    .orderBy(asc(pockets.name), asc(pockets.id));
}

/** A pocket backed by another account: the same check as the pocket's own form. */
export async function movePocketAccount(
  ctx: Pick<Ctx, "userId">,
  id: string,
  accountId: string,
): Promise<void> {
  await requireBackingAccount(ctx, accountId);
  const moved = await getDb()
    .update(pockets)
    .set({ backingAccountId: accountId })
    .where(and(eq(pockets.id, id), userScoped(ctx).owns(pockets)))
    .returning({ id: pockets.id });
  if (moved.length === 0) throw new PocketError("not_found");
}

/** How many of some movements are expenses linked to a pocket (categories-and-rules.md §3.5). */
export async function expensesAmong(
  ctx: Pick<Ctx, "userId">,
  transactionIds: readonly string[],
): Promise<number> {
  let found = 0;
  // In slices: a list of ids is one parameter each, and Postgres takes 65535 of them at most.
  for (let start = 0; start < transactionIds.length; start += 5000) {
    const rows = await getDb()
      .select({ id: pocketExpenseLinks.id })
      .from(pocketExpenseLinks)
      .where(
        and(
          userScoped(ctx).owns(pocketExpenseLinks),
          inArray(pocketExpenseLinks.transactionId, transactionIds.slice(start, start + 5000)),
        ),
      );
    found += rows.length;
  }
  return found;
}
