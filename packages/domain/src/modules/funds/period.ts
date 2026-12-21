import { type Cents } from "../../shared/money";
import { addDays, type CivilDate, lastDayOfMonth, type MonthKey, monthKey } from "../../shared/dates";
import { SOURCE_PRECEDENCE } from "../accounts";
import { moneyWeighted, type Xirr } from "../../shared/returns";
import type { PeriodDays } from "../../shared/period";
import { type MovementLike, transferredParts, valuePoints } from "./pension/metrics";
import { enteredOn, type OperationLike, pendingQuarters, type QuarterStatus } from "./pension/reconcile";
import { netOfFees, NO_FEES, type PensionFees } from "./pension/rules";
import { monthlyRhythm } from "./rules";

/**
 * The period engine of Funds (docs/design/funds-ux.md §5.2, §5.3). Pure: the caller reads the rows.
 *
 * A fund has no daily price: its value exists only where a person or a document says so. A gain
 * therefore runs between the **dates of two values**, and the money that went in counts only up to
 * the second one. So the gains of the years add up to the gain of "All", to the cent, in every case.
 */

/** A person's or a document's reading. `system` and `derived` are copies, never a valuation. */
const DOCUMENTED_SOURCES: readonly string[] = ["manual", "import"];

interface EntryLike {
  on: CivilDate;
  balanceCents: Cents;
  source: string;
}

/** The documented entries, one per day, newest first. On a tie, the source order of spec §7.1 wins. */
export function documentedEntries<T extends EntryLike>(entries: readonly T[]): T[] {
  const rank = (entry: T) => SOURCE_PRECEDENCE.indexOf(entry.source as (typeof SOURCE_PRECEDENCE)[number]);
  const byDay = new Map<CivilDate, T>();
  for (const entry of entries) {
    if (!DOCUMENTED_SOURCES.includes(entry.source)) continue;
    const held = byDay.get(entry.on);
    if (!held || rank(entry) < rank(held)) byDay.set(entry.on, entry);
  }
  return [...byDay.values()].sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0));
}

/** The last documented entry: the value of a pension fund, with its own date. */
export function latestDocumented<T extends EntryLike>(entries: readonly T[]): T | null {
  return documentedEntries(entries)[0] ?? null;
}

/**
 * What a fund is worth on a day (audit FND-3): its last documented value up to the reading that
 * describes that day — one taken on the 1st of the next month closes it. The home, a fund's page,
 * Investments and the export all read this one.
 */
export function fundValueAt<T extends ValuePoint>(points: readonly T[], on: CivilDate): T | null {
  return lastUpTo(points, closingDay(on));
}

/** A dated amount: a documented value of a fund. */
interface Dated {
  on: CivilDate;
}

/** Oldest first. */
export const sortedPoints = <T extends Dated>(points: readonly T[]): T[] =>
  [...points].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));

/** The newest point on or before a day; `null` when there is none. */
export const lastUpTo = <T extends Dated>(points: readonly T[], on: CivilDate): T | null => {
  let found: T | null = null;
  for (const point of points) if (point.on <= on && (found === null || point.on > found.on)) found = point;
  return found;
};

export interface ValuePoint {
  on: CivilDate;
  cents: Cents;
}

/** Every documented value, oldest first: the documented entries, and units × price (§5.2). */
export function documentedPoints(
  entries: readonly EntryLike[],
  movements: readonly MovementLike[] = [],
): ValuePoint[] {
  return valuePoints(
    documentedEntries(entries).map((entry) => ({ on: entry.on, cents: entry.balanceCents })),
    movements,
  ).map(({ on, cents }) => ({ on, cents }));
}

/** Of whom the money is (§5.3). A voluntary payment is yours. */
export interface MoneyOrigin {
  youCents: Cents;
  employerCents: Cents;
  tfrCents: Cents;
  otherCents: Cents;
}

const NO_ORIGIN: MoneyOrigin = { youCents: 0n, employerCents: 0n, tfrCents: 0n, otherCents: 0n };

/** One movement of money across the fund's boundary. */
export interface FundFlow {
  on: CivilDate;
  /** Gross. Positive into the fund, negative out of it. */
  chargedCents: Cents;
  /** `null` while the fee is unknown. */
  feeCents: Cents | null;
  origin: MoneyOrigin;
  /** False for a one-off: an initial capital, an enrolment, a voluntary payment, a transfer, an exit. */
  recurring: boolean;
}

const INFLOW_CLASSES: readonly string[] = ["contribution", "enrollment", "voluntary", "transfer_in"];

/**
 * The money of a fund, from its one register: every operation that moves money across the fund's
 * boundary, and the cost of one that moves none.
 *
 * A contribution of the payslip is recurring, and so is a voluntary payment the job found among
 * the movements (`source = rule`): it is the plan at work. One written by hand is a one-off. A fee
 * nobody has stated is `null`, never a zero.
 *
 * The periods the payslips accrued and the transfer schedule has carried, with no operation to
 * cover them yet, stand in, each at its own deadline, net of the fees the fund's list estimates.
 */
export function fundFlows(
  operations: readonly OperationLike[],
  quarters: readonly QuarterStatus[] = [],
  fees: PensionFees = NO_FEES,
): FundFlow[] {
  const flows: FundFlow[] = [];
  for (const operation of operations) {
    const origin = {
      youCents: operation.workerCents,
      employerCents: operation.employerCents,
      tfrCents: operation.tfrCents,
      otherCents: operation.otherCents,
    };
    const gross = origin.youCents + origin.employerCents + origin.tfrCents + origin.otherCents;
    const feeCents = operation.feesUnknown ? null : operation.feesCents;
    if (INFLOW_CLASSES.includes(operation.classification)) {
      flows.push({
        on: enteredOn(operation),
        chargedCents: gross,
        feeCents,
        origin,
        recurring: operation.classification === "contribution" || operation.source === "rule",
      });
    } else if (operation.classification === "withdrawal") {
      // An exit's gross amount is what left the position, however it was signed when written.
      flows.push({
        on: operation.operationDate,
        chargedCents: gross < 0n ? gross : -gross,
        feeCents,
        origin: NO_ORIGIN,
        recurring: false,
      });
    } else if (operation.feesCents !== 0n) {
      // A switch moves no money across the boundary, but what it costs is still a cost.
      flows.push({
        on: operation.operationDate,
        chargedCents: 0n,
        feeCents,
        origin: NO_ORIGIN,
        recurring: false,
      });
    }
  }
  for (const quarter of quarters) {
    if (quarter.status !== "transferred" || quarter.due === null) continue;
    // Only the components no operation covers: a quarter with an operation is that operation.
    const accrued = (component: string) =>
      quarter.components.find((one) => one.component === component && one.status === "transferred")
        ?.accruedCents ?? 0n;
    const { contributionCents: contribution, enrollmentCents: enrollment } = transferredParts(
      quarter,
      operations,
    );
    if (contribution !== 0n) {
      flows.push({
        on: quarter.due,
        chargedCents: contribution,
        feeCents: netOfFees(contribution, 0n, fees).feesCents,
        origin: {
          ...NO_ORIGIN,
          youCents: accrued("worker"),
          employerCents: accrued("employer"),
          tfrCents: accrued("tfr"),
        },
        recurring: true,
      });
    }
    if (enrollment !== 0n) {
      flows.push({
        on: quarter.due,
        chargedCents: enrollment,
        feeCents: netOfFees(0n, enrollment, fees).feesCents,
        // The payslips' enrolment quota has one line for both sides: it is its own line here too.
        origin: { ...NO_ORIGIN, otherCents: enrollment },
        recurring: false,
      });
    }
  }
  return flows.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
}

/** A span of days, both ends included, `from` `null` for "All": the shared period's days. */
export type { PeriodDays as FundPeriod };
export { allPeriod, yearPeriod } from "../../shared/period";

/**
 * The last day whose reading still describes a span ending on `to`. A value recorded on the 1st
 * describes the month just closed (decision 3 of §9): without this, December would end up in the
 * year after, since Mattia records the value on the 1st.
 */
export function closingDay(to: CivilDate): CivilDate {
  return to === lastDayOfMonth(monthKey(to)) ? addDays(to, 1) : to;
}

/**
 * The inverse of {@link closingDay}: the day a reading describes. One taken on the 1st closes the month
 * before (decision 3 of §9); any other describes its own day.
 */
export function describedDay(on: CivilDate): CivilDate {
  return on.endsWith("-01") ? addDays(on, -1) : on;
}

export interface PeriodMeasure {
  /** `no_value`: no documented value falls in the period, so its gain is not determinable, never 0. */
  status: "measured" | "no_value";
  /** `s` and `V(s)` of §5.2: `null` while nothing can be measured from. */
  start: ValuePoint | null;
  /** `a(p)`: the last documented value the period can see, older than the period if none is in it. */
  end: ValuePoint | null;
  /** The flows in `(s, a(p)]`, what the gain is net of. `null` under `no_value`. */
  flowsCents: Cents | null;
  /** The explicit fees of those flows, the known ones. `null` under `no_value`. */
  feesCents: Cents | null;
  /** True when one of those fees is unknown. */
  feesPartial: boolean;
  gainCents: Cents | null;
  /** Gain + fees: what the value did, with the deposits and the fees taken out (§5.3). */
  marketCents: Cents | null;
  /** Modified Dietz over `(s, a(p)]`. `null` under the capital threshold of Investments. */
  rate: number | null;
  /** Only over 365 days or more; `null` otherwise. */
  xirr: Xirr | null;
  /**
   * The money that went in, gross, that the period's values see: the flows in `(s, a(p)]`, the ones
   * the gain is net of. A flow still waiting for its value counts in the period that values it
   * (PERS-994). `0` under `no_value`. Exits are not counted; a reversal is.
   */
  paidInCents: Cents;
  /** The known fees charged on the days of the period: they stand even with no value to measure. */
  feesPaidCents: Cents;
  /** Of whom that money is: the same flows as `paidInCents`. */
  origin: MoneyOrigin;
  /** Flows of the period dated after `a(p)`, or all of them with no value: no value has seen them yet. */
  notInValueCents: Cents;
}

const inCalendar = (flow: FundFlow, period: PeriodDays) =>
  (period.from === null || flow.on >= period.from) && flow.on <= period.to;

/** Σ of the origins of flows or of measures. */
export function sumOrigin(flows: readonly { origin: MoneyOrigin }[]): MoneyOrigin {
  const origin = { ...NO_ORIGIN };
  for (const { origin: one } of flows) {
    origin.youCents += one.youCents;
    origin.employerCents += one.employerCents;
    origin.tfrCents += one.tfrCents;
    origin.otherCents += one.otherCents;
  }
  return origin;
}

/**
 * Where a period starts from. The previous period's last value when there is one; otherwise the
 * day before the first flow, at zero. A first value with no money before it is a position and not
 * a gain, so it is itself the starting point.
 */
export function startOf(
  before: ValuePoint | null,
  points: readonly ValuePoint[],
  flows: readonly FundFlow[],
): ValuePoint | null {
  if (before !== null) return before;
  const first = points[0] ?? null;
  // Only money that came in: a switch's cost or an exit says nothing about what the value is made of.
  const firstFlow = flows
    .filter((flow) => flow.chargedCents > 0n)
    .reduce<CivilDate | null>(
      (oldest, flow) => (oldest === null || flow.on < oldest ? flow.on : oldest),
      null,
    );
  if (first === null) return null;
  if (firstFlow === null || firstFlow > first.on) return first;
  return { on: addDays(firstFlow, -1), cents: 0n };
}

/**
 * The money paid in through the flows a period's values see, and of whom it is. Money counts as paid
 * in only in the period whose value first sees it (PERS-994): the flows the gain is net of, so a
 * contribution still waiting for its value is not in the base of the return yet.
 */
function paidOf(seen: readonly FundFlow[]): { paidInCents: Cents; origin: MoneyOrigin } {
  const origin = sumOrigin(seen);
  return {
    paidInCents: origin.youCents + origin.employerCents + origin.tfrCents + origin.otherCents,
    origin,
  };
}

/** Everything §5.2 and §5.3 say about one fund over one period. */
export function measurePeriod(input: {
  points: readonly ValuePoint[];
  flows: readonly FundFlow[];
  period: PeriodDays;
}): PeriodMeasure {
  const { flows, period } = input;
  const points = [...input.points].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  const before = period.from === null ? null : lastUpTo(points, closingDay(addDays(period.from, -1)));
  const end = lastUpTo(points, closingDay(period.to));

  const calendar = flows.filter((flow) => inCalendar(flow, period));
  const feesPaidCents = calendar.reduce<Cents>((sum, flow) => sum + (flow.feeCents ?? 0n), 0n);
  const notInValueCents = calendar
    .filter((flow) => end === null || flow.on > end.on)
    .reduce<Cents>((sum, flow) => sum + flow.chargedCents, 0n);
  const common = { feesPaidCents, notInValueCents };

  const start = end === null ? null : startOf(before, points, flows);
  // No new value since the previous period: its flows wait for the next value, so the sum still holds.
  if (end === null || start === null || (before !== null && end.on <= before.on)) {
    return {
      status: "no_value",
      start: null,
      end,
      flowsCents: null,
      feesCents: null,
      feesPartial: false,
      gainCents: null,
      marketCents: null,
      rate: null,
      xirr: null,
      ...paidOf([]),
      ...common,
    };
  }

  const counted = flows.filter((flow) => flow.on > start.on && flow.on <= end.on);
  const flowsCents = counted.reduce<Cents>((sum, flow) => sum + flow.chargedCents, 0n);
  const feesCents = counted.reduce<Cents>((sum, flow) => sum + (flow.feeCents ?? 0n), 0n);
  const gainCents = end.cents - start.cents - flowsCents;
  const dated = counted.map((flow) => ({ on: flow.on, cents: flow.chargedCents }));
  return {
    status: "measured",
    start,
    end,
    flowsCents,
    feesCents,
    feesPartial: counted.some((flow) => flow.feeCents === null),
    gainCents,
    marketCents: gainCents + feesCents,
    ...rateOf(
      moneyWeighted({
        from: start.on,
        to: end.on,
        startCents: start.cents,
        endCents: end.cents,
        pnlCents: gainCents,
        flows: dated,
      }),
    ),
    ...paidOf(counted),
    ...common,
  };
}

/**
 * What the projection runs on (decision 8 of §9): the plan when there is one, otherwise the average
 * of the recurring payments alone. A one-off says nothing about what goes in from here on.
 */
export function projectionMonthly(input: {
  planCents: Cents | null;
  flows: readonly FundFlow[];
  months: readonly MonthKey[];
}): Cents {
  if (input.planCents !== null && input.planCents > 0n) return input.planCents;
  return monthlyRhythm(
    input.flows.filter((flow) => flow.recurring),
    input.months,
  );
}

/** "On the way" (§5.3), always as of today: accrued in the payslips, not yet in the fund. */
export function onTheWay(quarters: readonly QuarterStatus[]) {
  const pending = pendingQuarters(quarters);
  return { cents: pending.reduce<Cents>((sum, quarter) => sum + quarter.cents, 0n), quarters: pending };
}

/** The rate and the XIRR of a span, as a fund's measure keeps them (its average capital stays out). */
function rateOf(measured: ReturnType<typeof moneyWeighted>): { rate: number | null; xirr: Xirr | null } {
  return { rate: measured.rate, xirr: measured.xirr };
}
