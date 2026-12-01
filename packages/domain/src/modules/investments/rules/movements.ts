// The movements of a service's account as Investments counts them (PERS-342, PERS-815): money in is a
// deposit, money out a withdrawal, except a movement that only paid a trade of the service.
import { type CivilDate, daysBetween } from "../../../shared/dates";
import type { Cents } from "../../../shared/money";
import type { EventLike } from "./book";
import type { OperationKind } from "./vocabulary";
import { cashEffect } from "./value";

/** A movement of the account in Accounts, as `movementsByAccount` gives it. */
export interface AccountMovementLike {
  id: string;
  on: CivilDate;
  occurredAt: Date;
  cents: Cents;
  transferGroupId: string | null;
  type: "income" | "expense" | "transfer";
}

/** How far from its trade the movement that paid it may fall: settlement T+2 over a weekend is 4 days. */
export const PAYMENT_DAYS = 5;

/** What a bank debits or credits for a trade typed in the portfolio. */
const TRADE_KINDS: ReadonlySet<OperationKind> = new Set(["buy", "sell", "close", "income", "fee"]);

/**
 * The movements a trade typed in the portfolio already paid (PERS-815): on an account a bank reads,
 * the debit of a purchase is a movement too, and counting both would take the money out twice. An
 * income or an expense — never a giroconto, which is money moved in or out — of exactly the trade's
 * cash, or of each of its legs when the bank books the fee apart, at most {@link PAYMENT_DAYS} away;
 * the nearest one, then the oldest. Each pairs once.
 */
export function paidByTrades(
  movements: readonly AccountMovementLike[],
  events: readonly EventLike[],
): Set<string> {
  const paid = new Set<string>();
  const candidates = movements.filter((movement) => movement.type !== "transfer" && movement.cents !== 0n);
  const take = (cents: Cents, day: CivilDate): boolean => {
    let best: AccountMovementLike | null = null;
    let bestApart = Infinity;
    for (const movement of candidates) {
      if (paid.has(movement.id) || movement.cents !== cents) continue;
      const apart = Math.abs(daysBetween(movement.on, day));
      if (apart <= PAYMENT_DAYS && apart < bestApart) {
        best = movement;
        bestApart = apart;
      }
    }
    if (best !== null) paid.add(best.id);
    return best !== null;
  };
  for (const event of events) {
    if (event.origin !== "manual" || !event.operations.some((one) => TRADE_KINDS.has(one.kind))) continue;
    const cash = event.operations.reduce<Cents>((sum, one) => sum + cashEffect(one), 0n);
    if (cash === 0n || take(cash, event.on)) continue;
    // A bank may book the trade and its fee as two movements: each leg then pairs on its own.
    for (const one of event.operations) if (cashEffect(one) !== 0n) take(cashEffect(one), event.on);
  }
  return paid;
}

/**
 * The movements from the first period on as events of the book: money in a deposit, money out a
 * withdrawal, a movement in `skip` (paid by a trade) left out. `from` null: none (a service with no
 * period). A movement counts by its day: one of the first day booked before the hour the service
 * was opened is moved to that hour, or the book would leave it out of every period.
 */
export function movementEvents(
  movements: readonly AccountMovementLike[],
  from: { on: CivilDate; startsAt: Date } | null,
  skip: ReadonlySet<string> = new Set(),
): EventLike[] {
  if (from === null) return [];
  return movements
    .filter((movement) => movement.on >= from.on && movement.cents !== 0n)
    .filter((movement) => !skip.has(movement.id))
    .map((movement) => ({
      id: movement.id,
      on: movement.on,
      occurredAt:
        movement.on === from.on && movement.occurredAt < from.startsAt ? from.startsAt : movement.occurredAt,
      seq: 0n,
      origin: "provider" as const,
      transferGroupId: movement.transferGroupId,
      operations: [
        {
          leg: "main" as const,
          holdingId: null,
          kind: movement.cents > 0n ? ("deposit" as const) : ("withdrawal" as const),
          quantity: null,
          unitPrice: null,
          priceCurrency: null,
          amountCents: movement.cents,
          fxRate: null,
          validUntil: null,
        },
      ],
    }));
}

/** A deposit or a withdrawal typed in the module: from PERS-815 the account's movements are the money in and out. */
export function isTypedFlow(event: EventLike): boolean {
  return (
    event.origin === "manual" &&
    event.operations.some((one) => one.kind === "deposit" || one.kind === "withdrawal")
  );
}
