import {
  type CivilDate,
  civilDateIn,
  minutesOfDayIn,
  startOfDayIn,
  wallClockIn,
} from "../../../shared/dates";
import {
  displayPayee,
  type IncomingTransaction,
  type NewTransaction,
  type ProviderResolution,
  type StoredTransaction,
  type TransactionPatch,
} from "./records";
import { type EditableField, type MergeableField, type TransactionType } from "./vocabulary";

/* Merge */

/**
 * The type a row gets. The provider's own word is kept unless the sign contradicts it, because the
 * table checks that an expense is never positive and an income never negative; a movement with a
 * counterpart is a transfer, the one type both signs are allowed under. A documented zero keeps
 * whatever the provider called it — zero is a value, not a missing amount (spec §4.3).
 */
export function resolveType(
  incoming: Pick<IncomingTransaction, "type" | "amountCents" | "counterpartExternalId">,
): TransactionType {
  if (incoming.type === "transfer" || incoming.counterpartExternalId !== null) return "transfer";
  if (incoming.amountCents < 0n) return "expense";
  if (incoming.amountCents > 0n) return "income";
  return incoming.type;
}

/** The row an incoming movement is created as. Category and labels seed the user-owned fields. */
export function toNewTransaction(
  incoming: IncomingTransaction,
  resolution: ProviderResolution,
): NewTransaction {
  return {
    accountId: resolution.accountId,
    occurredAt: incoming.occurredAt,
    // Absent: the column's own default, a day without a time.
    ...(incoming.timeKnown === undefined ? {} : { timeKnown: incoming.timeKnown }),
    amountCents: incoming.amountCents,
    currency: incoming.currency,
    type: resolveType(incoming),
    state: incoming.state,
    // A giroconto has no category, whatever the source files it under.
    categoryId: resolveType(incoming) === "transfer" ? null : resolution.categoryId,
    payee: displayPayee(incoming.payee),
    note: incoming.note,
    labelIds: resolution.labelIds,
  };
}

/**
 * A movement whose time of day is the sync's (PERS-907) on a row already stored: the row keeps the
 * time it has — on the movement's day, should the source move it — and a row without one stays so.
 * Only the first sync that sees a movement gives it a time.
 */
export function keepStoredTime(
  current: Pick<StoredTransaction, "occurredAt" | "timeKnown">,
  incoming: IncomingTransaction,
  timeZone: string,
): IncomingTransaction {
  if (!incoming.timeFromSync) return incoming;
  const day = civilDateIn(incoming.occurredAt, timeZone);
  const timeKnown = current.timeKnown ?? false;
  const occurredAt =
    civilDateIn(current.occurredAt, timeZone) === day
      ? current.occurredAt
      : timeKnown
        ? wallClockIn(day, minutesOfDayIn(current.occurredAt, timeZone), timeZone)
        : startOfDayIn(day, timeZone);
  return { ...incoming, occurredAt, timeKnown };
}

export function isLocallyEdited(locallyEdited: readonly string[], field: MergeableField): boolean {
  return locallyEdited.includes(field);
}

function sameLabels(current: readonly string[], incoming: readonly string[]): boolean {
  if (current.length !== incoming.length) return false;
  const mine = new Set(current);
  return incoming.every((id) => mine.has(id));
}

interface ProviderMergePlan {
  /** Only the fields that change, and only those the user has not claimed. */
  patch: TransactionPatch;
  changed: boolean;
  /** The fields left alone because they are in `locally_edited`, for the sync's own report. */
  protectedFields: MergeableField[];
}

/**
 * What a sync may write over a row it has seen before (spec §7.2).
 *
 * A field named in `locally_edited` is never written again, whatever it is: payee, amount and date
 * belong to the provider and category, labels and note to the user, but the marker outranks both,
 * so a field a person has touched stays theirs for good. Category, labels and note still follow
 * the provider while they carry no marker — until the first local edit they are simply the
 * provider's values. Visibility is absent on purpose: `hidden_at` is the user's alone and no sync
 * writes it.
 *
 * Fields already equal are not in the patch, so an unchanged movement produces no write at all and
 * re-reading the same window stays idempotent.
 */
export function planProviderMerge(
  current: StoredTransaction,
  incoming: IncomingTransaction,
  resolution: ProviderResolution,
): ProviderMergePlan {
  const patch: TransactionPatch = {};
  const protectedFields: MergeableField[] = [];

  const take = <K extends keyof TransactionPatch>(
    field: MergeableField,
    key: K,
    value: TransactionPatch[K],
    equal: boolean,
  ): void => {
    if (isLocallyEdited(current.locallyEdited, field)) {
      protectedFields.push(field);
      return;
    }
    if (equal) return;
    patch[key] = value;
  };

  take("accountId", "accountId", resolution.accountId, current.accountId === resolution.accountId);
  take(
    "occurredAt",
    "occurredAt",
    incoming.occurredAt,
    current.occurredAt.getTime() === incoming.occurredAt.getTime(),
  );
  // Whether the time is known follows the instant it describes, under the same marker.
  const timeKnown = incoming.timeKnown ?? false;
  if (!isLocallyEdited(current.locallyEdited, "occurredAt") && (current.timeKnown ?? false) !== timeKnown) {
    patch.timeKnown = timeKnown;
  }
  take("amountCents", "amountCents", incoming.amountCents, current.amountCents === incoming.amountCents);
  take("currency", "currency", incoming.currency, current.currency === incoming.currency);
  const type = resolveType(incoming);
  take("type", "type", type, current.type === type);
  take("state", "state", incoming.state, current.state === incoming.state);
  const payee = displayPayee(incoming.payee);
  take("payee", "payee", payee, current.payee === payee);
  // A giroconto has no category: the source's category is dropped while the row stays a transfer.
  const transfer = (isLocallyEdited(current.locallyEdited, "type") ? current.type : type) === "transfer";
  const categoryId = transfer ? null : resolution.categoryId;
  // A source with no category for a movement only takes back its own: it never erases one a
  // person, a rule or the cascade gave (PERS-912) — a bank gives none at all, at every reading.
  const silent = categoryId === null && current.categoryId !== null && current.categoryOrigin !== "provider";
  if (!silent) take("categoryId", "categoryId", categoryId, current.categoryId === categoryId);
  // Even a category the person chose: the table refuses a giroconto with one.
  if (transfer && current.categoryId !== null) patch.categoryId = null;
  take("note", "note", incoming.note, current.note === incoming.note);
  take("labels", "labelIds", resolution.labelIds, sameLabels(current.labelIds, resolution.labelIds));

  return { patch, changed: Object.keys(patch).length > 0, protectedFields };
}

/** The fields a person may change, as the interface submits them. Absent means "leave alone". */
export interface UserEdit {
  categoryId?: string | null;
  note?: string | null;
  labelIds?: readonly string[];
}

interface UserEditPlan {
  patch: TransactionPatch;
  changed: boolean;
  /** The new `locally_edited`: the markers already there plus the fields this edit changes. */
  locallyEdited: string[];
}

/**
 * A local edit, and the marker it leaves behind (spec §7.2): every field it actually changes joins
 * `locally_edited` and is never overwritten by a sync again. Only a real change marks a field — a
 * form resubmitted with the provider's own values claims nothing, so the movement keeps following
 * the provider until the person really disagrees with it. Markers are never removed and the list
 * is kept sorted, so the column does not churn between equal states.
 */
export function planUserEdit(current: StoredTransaction, edit: UserEdit): UserEditPlan {
  const patch: TransactionPatch = {};
  const edited: EditableField[] = [];

  if (edit.categoryId !== undefined && edit.categoryId !== current.categoryId) {
    patch.categoryId = edit.categoryId;
    edited.push("categoryId");
  }
  if (edit.note !== undefined && edit.note !== current.note) {
    patch.note = edit.note;
    edited.push("note");
  }
  if (edit.labelIds !== undefined && !sameLabels(current.labelIds, edit.labelIds)) {
    patch.labelIds = edit.labelIds;
    edited.push("labels");
  }

  return {
    patch,
    changed: edited.length > 0,
    locallyEdited: markLocallyEdited(current.locallyEdited, edited),
  };
}

/** `locally_edited` with `edited` added: a set, sorted, and never losing a marker. */
export function markLocallyEdited(
  locallyEdited: readonly string[],
  edited: readonly EditableField[],
): string[] {
  return [...new Set([...locallyEdited, ...edited])].sort();
}

/* Categories: the same marker, on the fields a person can change here */

/**
 * What `categories.locally_edited` may hold. `name` is the one the two-way sync acts on — it makes
 * the local name win and be written to the source — and it is dropped again once the source has been told,
 * because from then on the two agree. `type` is never dropped: the source has no income/expense/
 * transfer of its own to disagree with, so a type chosen here is local for good (spec §9.1).
 */
type CategoryEditableField = "name" | "type";

/** `locally_edited` for a category, with `edited` added: a set, sorted, never losing a marker. */
export function markCategoryEdited(
  locallyEdited: readonly string[],
  edited: readonly CategoryEditableField[],
): string[] {
  return [...new Set([...locallyEdited, ...edited])].sort();
}

/**
 * A settled push takes the `name` marker off again — the local value did not lose, it arrived —
 * and that happens in one SQL statement in `service.ts` (`array_remove`), never as a read and a
 * write around it: a rename saved in between would be the one thing lost.
 */

/* Disappeared upstream */

/**
 * A stored row as the removal check sees it. `key` is only ever tested for membership in the set
 * of keys the answer returned, so it may be the provider's external id or the local id — whichever
 * the caller can produce — as long as one call uses the same kind on both sides. The provider's id
 * lives in `provider_links`, not in `transactions` (spec §4.3), so a caller inside this module
 * usually has only the local one.
 */
export interface WindowRow {
  id: string;
  key: string;
  occurredAt: Date;
  removedUpstreamAt: Date | null;
}

interface UpstreamRemovalPlan {
  /** Rows to stamp with `removed_upstream_at`: inside the window, and no longer returned. */
  removed: string[];
  /** Rows to clear it on: the provider is sending them again. */
  restored: string[];
}

/**
 * What the re-read window says about rows the provider did not return (spec §7.2, §9.1).
 *
 * The window is the whole argument: the source is read back over a few days, not listed in full, so a
 * row outside it is simply not covered by this answer and is never touched — the only rows that
 * can be declared gone are those the provider was asked about and did not send. A row that comes
 * back has the stamp cleared and counts again. Nothing is ever deleted, and a row already stamped
 * and still missing produces no second write.
 */
export function planUpstreamRemovals(
  stored: readonly WindowRow[],
  returnedKeys: readonly string[],
  window: { from: CivilDate; to: CivilDate },
  timeZone: string,
): UpstreamRemovalPlan {
  const returned = new Set(returnedKeys);
  const plan: UpstreamRemovalPlan = { removed: [], restored: [] };
  for (const row of stored) {
    const on = civilDateIn(row.occurredAt, timeZone);
    if (on < window.from || on > window.to) continue;
    if (returned.has(row.key)) {
      if (row.removedUpstreamAt !== null) plan.restored.push(row.id);
    } else if (row.removedUpstreamAt === null) {
      plan.removed.push(row.id);
    }
  }
  return plan;
}

/* Pending → booked */

/** A row of one account as the pending → booked pairing reads it. */
export interface ReplacementRow {
  id: string;
  occurredAt: Date;
  amountCents: bigint;
  currency: string;
  createdAt: Date;
}

/** The longest gap between a pending row and the booked one that takes its place. */
export const REPLACEMENT_DAYS = 7;
const REPLACEMENT_MS = REPLACEMENT_DAYS * 86_400_000;

/**
 * Which booked row takes each dropped pending row's place (PERS-956): the bank gives the booked
 * movement an id of its own, so the person's choices on the pending one would go with it. Same
 * amount and currency, written after the pending row, within a week of it; the closest day first,
 * each booked row at most once. A pending row with no such booked row (cancelled) gets none.
 */
export function pairPendingWithBooked(
  pending: readonly ReplacementRow[],
  booked: readonly ReplacementRow[],
): Map<string, string> {
  const candidates = pending.flatMap((from) =>
    booked
      .filter(
        (to) =>
          to.amountCents === from.amountCents &&
          to.currency === from.currency &&
          to.createdAt > from.createdAt &&
          Math.abs(to.occurredAt.getTime() - from.occurredAt.getTime()) <= REPLACEMENT_MS,
      )
      .map((to) => ({
        from: from.id,
        to: to.id,
        gap: Math.abs(to.occurredAt.getTime() - from.occurredAt.getTime()),
      })),
  );
  candidates.sort(
    (left, right) =>
      left.gap - right.gap || left.from.localeCompare(right.from) || left.to.localeCompare(right.to),
  );
  const pairs = new Map<string, string>();
  const taken = new Set<string>();
  for (const { from, to } of candidates) {
    if (pairs.has(from) || taken.has(to)) continue;
    pairs.set(from, to);
    taken.add(to);
  }
  return pairs;
}
