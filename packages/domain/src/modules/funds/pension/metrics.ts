import { type CivilDate, daysBetween, lastDayOfMonth, type MonthKey, monthKey } from "../../../shared/dates";
import type { Cents } from "../../../shared/money";
import { simpleReturn } from "../../../shared/returns";
import {
  accruedTotal,
  awaitingCredit,
  enteredOn,
  type OperationLike,
  type PendingQuarter,
  pendingQuarters,
  type QuarterStatus,
} from "./reconcile";
import { netOfFees, NO_FEES, type PensionFees } from "./rules";

/**
 * The pension fund's figures (spec §7.7; GC §1, §9.1–9.3, §12; plan F6 §3.4.7): six quantities that
 * are never interchangeable — accrued, paid in, invested, value, gain, still to be credited —, each
 * with its date. Pure. A figure that cannot be computed is `null` with the reason, never a guess.
 */

export interface MovementLike {
  operationId: string;
  compartment: string;
  units: string;
  unitPrice: string | null;
  unitPriceDate: CivilDate | null;
}

/** The value as a document or a person dated it: never "today" (GC §12). */
export interface DatedValue {
  cents: Cents;
  on: CivilDate;
  source: "statement" | "manual";
}

export type { PendingQuarter };

type GainReason = "no_value" | "nothing_paid" | "outflows_unknown";

export interface PensionMetrics {
  value: DatedValue | null;
  /** Worker + employer + TFR of the payslips (enrolment apart). */
  accruedCents: Cents;
  /**
   * Gross inflows of contributions, enrolment and voluntary payments (GC §9.1), fees included —
   * what the provider's own site measures the gain against (owner, 2026-10-11) —, up to the
   * value's date.
   */
  paidInCents: Cents;
  /** Of which the enrolment quotas. */
  enrollmentCents: Cents;
  /** Of which voluntary payments. */
  voluntaryCents: Cents;
  transfersInCents: Cents;
  withdrawalsCents: Cents;
  feesCents: Cents;
  feesEnrollmentCents: Cents;
  feesAssociationCents: Cents;
  feesOtherCents: Cents;
  /** Net of explicit fees: what bought units. */
  investedCents: Cents;
  /**
   * Value − paid in − transfers in + outflows (GC §9.3), over the operations up to the value's
   * date, or `null` when nothing is known to have gone in: a value is then a position, not a gain.
   */
  gainCents: Cents | null;
  /**
   * What the gain is measured against: the fund's own inflows when it has any, otherwise what the
   * transfer schedule has carried by the value's date. The figure the header prints beside the
   * gain, so the two always belong to each other.
   */
  gainBasisCents: Cents;
  /** True when that basis is the schedule's word and not the fund's own operations. */
  standsOnPayslips: boolean;
  /** Gain ÷ paid in, not annualised (GC §9.2). */
  gainFraction: number | null;
  gainReason: GainReason | null;
  pendingCents: Cents;
  pending: PendingQuarter[];
  /**
   * Accrued of the quarters whose transfer deadline has passed with no export to check them
   * against, their enrolment quotas included (GC §1 keeps it apart from
   * {@link PensionMetrics.paidInCents}, which only the fund's own operations feed): what the
   * schedule in Settings says has reached the fund by now.
   */
  transferredCents: Cents;
  /** The last month of the last quarter the fund credited (GC §12 "coperte fino a"). */
  coveredUntil: MonthKey | null;
  units: string | null;
  compartments: string[];
  lastPrice: { price: string; on: CivilDate } | null;
  /** Operations dated after the value: left out of the gain, shown apart. */
  laterCents: Cents;
}

const SCALE = 1_000_000n;

/** Decimal text → millionths, exactly. */
function micro(text: string): bigint {
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = text.replace(/^[-+]/, "").split(".");
  const value = BigInt(whole || "0") * SCALE + BigInt((fraction + "000000").slice(0, 6));
  return negative ? -value : value;
}

function fromMicro(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / SCALE;
  const fraction = (abs % SCALE).toString().padStart(6, "0").slice(0, decimals);
  return `${negative ? "-" : ""}${whole}${decimals > 0 ? `.${fraction}` : ""}`;
}

/** How many decimals a unit count is printed with, by the provider and by the twins. */
const UNIT_DECIMALS = 3;

/**
 * Units added up without inventing precision (GC §13): as many decimals as the most precise value
 * holds, the zeros `numeric(18,6)` pads them with in the database left out, and never fewer than
 * the three the provider prints.
 */
export function sumUnits(values: readonly string[]): string | null {
  if (values.length === 0) return null;
  const decimals = Math.max(
    UNIT_DECIMALS,
    ...values.map((value) => (value.split(".")[1] ?? "").replace(/0+$/, "").length),
  );
  return fromMicro(
    values.reduce((sum, value) => sum + micro(value), 0n),
    Math.min(decimals, 6),
  );
}

/**
 * The compartment the fund's units are in now, which is what the management cost applies to. The
 * movements know it even when the fund's own field was left empty. Over two compartments, the one
 * with the most units: the line has room for one rate.
 */
export function currentCompartment(
  movements: readonly MovementLike[],
  fallback: string | null = null,
): string | null {
  const held = new Map<string, bigint>();
  for (const movement of movements) {
    held.set(movement.compartment, (held.get(movement.compartment) ?? 0n) + micro(movement.units));
  }
  let largest: string | null = null;
  for (const [compartment, units] of [...held].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (units > 0n && (largest === null || units > held.get(largest)!)) largest = compartment;
  }
  return largest ?? fallback;
}

export function operationUnits(movements: readonly MovementLike[]): string {
  return sumUnits(movements.map((movement) => movement.units)) ?? "0";
}

/** The day an operation's units were priced: the latest, and `null` unless every one has it. */
export function operationValuedOn(
  movements: readonly Pick<MovementLike, "unitPriceDate">[],
): CivilDate | null {
  if (movements.length === 0 || movements.some((movement) => movement.unitPriceDate === null)) return null;
  return movements
    .map((movement) => movement.unitPriceDate!)
    .sort()
    .at(-1)!;
}

const gross = (operation: OperationLike) =>
  operation.workerCents + operation.employerCents + operation.tfrCents + operation.otherCents;

/**
 * What the payslips say a transferred quarter carried that no operation of the fund's covers: only
 * its components still `transferred` (no credit known), so a quarter with an operation is that
 * operation and never counted twice. Contribution and enrolment apart, gross.
 *
 * An operation with no competence period cannot be tied to a quarter: while the fund has one of a
 * kind, the schedule does not stand in for that kind, or the same money would count twice (an
 * enrolment written by hand has no period).
 */
export function transferredParts(
  quarter: QuarterStatus,
  operations: readonly Pick<OperationLike, "classification" | "competenceYear" | "competenceQuarter">[] = [],
): { contributionCents: Cents; enrollmentCents: Cents } {
  if (quarter.status !== "transferred") return { contributionCents: 0n, enrollmentCents: 0n };
  const unlinked = (classification: string) =>
    operations.some(
      (operation) =>
        operation.classification === classification &&
        (operation.competenceYear === null || operation.competenceQuarter === null),
    );
  const open = quarter.components.filter((one) => one.status === "transferred");
  const openSum = (pick: (component: string) => boolean) =>
    open.filter((one) => pick(one.component)).reduce<Cents>((sum, one) => sum + (one.accruedCents ?? 0n), 0n);
  return {
    contributionCents: unlinked("contribution") ? 0n : openSum((component) => component !== "enrollment"),
    enrollmentCents: unlinked("enrollment") ? 0n : openSum((component) => component === "enrollment"),
  };
}

/** {@link transferredParts} with the fees Settings records as the estimate of what was taken off. */
function transferredFlow(quarter: QuarterStatus, fees: PensionFees, operations: readonly OperationLike[]) {
  const { contributionCents, enrollmentCents } = transferredParts(quarter, operations);
  return netOfFees(contributionCents, enrollmentCents, fees);
}

export function pensionMetrics(input: {
  value: DatedValue | null;
  operations: readonly OperationLike[];
  movements: readonly MovementLike[];
  quarters: readonly QuarterStatus[];
  /** The fees Settings records, for the quarters only the payslips know of. */
  fees?: PensionFees;
}): PensionMetrics {
  const { value, quarters } = input;
  const fees = input.fees ?? NO_FEES;
  const until = value?.on ?? null;
  const counted = input.operations.filter((operation) => until === null || enteredOn(operation) <= until);
  const later = input.operations.filter((operation) => until !== null && enteredOn(operation) > until);
  const byClass = (classes: readonly string[], rows: readonly OperationLike[] = counted) =>
    rows.filter((operation) => classes.includes(operation.classification));
  const total = (rows: readonly OperationLike[], pick: (operation: OperationLike) => Cents) =>
    rows.reduce<Cents>((sum, operation) => sum + pick(operation), 0n);

  const inflows = byClass(["contribution", "enrollment", "voluntary"]);
  const paidIn = total(inflows, gross);
  const transfersIn = total(byClass(["transfer_in"]), gross);
  const withdrawals = byClass(["withdrawal"]);
  // An exit's gross amount is what left the position; recorded as a positive figure.
  const withdrawalsCents = total(withdrawals, (operation) => {
    const amount = gross(operation);
    return amount < 0n ? -amount : amount;
  });

  // What the schedule says has left for the fund, with no document of the fund's to confirm it
  // (GC §1 keeps it apart from what the fund's own operations say was credited).
  const transferred = quarters.filter((quarter) => quarter.status === "transferred");
  const transferredCents = transferred.reduce<Cents>(
    (sum, quarter) => sum + transferredFlow(quarter, fees, input.operations).grossCents,
    0n,
  );

  /*
    What the gain is measured against: the fund's own inflows, plus every quarter the schedule has
    carried that no operation covers yet, up to the value's own date (money that left after the
    statement is not inside the value it is compared to). Measuring against the operations alone
    left out a quarter not yet entered and read it as gain (+853,44 € instead of +11,64 €,
    owner, 2026-12-12); measuring against a zero turned the whole position into "gain" (owner,
    2026-09-20).
  */
  const standsOnPayslips = inflows.length === 0 && transferredCents !== 0n;
  const carried = transferred.filter(
    (quarter) => quarter.due !== null && (until === null || quarter.due <= until),
  );
  const carriedCents = carried.reduce<Cents>(
    (sum, quarter) => sum + transferredFlow(quarter, fees, input.operations).grossCents,
    0n,
  );
  const basis = paidIn + carriedCents;

  let gainCents: Cents | null = null;
  let gainReason: GainReason | null = null;
  if (value === null) gainReason = "no_value";
  else gainCents = value.cents - basis - transfersIn + withdrawalsCents;
  let gainFraction: number | null = null;
  if (gainCents !== null) {
    if (basis + transfersIn <= 0n) {
      // Nothing is known to have gone in, so the value cannot be split into money put in and money
      // made: the gain is unknown rather than equal to the whole position.
      gainCents = null;
      gainReason = "nothing_paid";
    } else gainFraction = simpleReturn(gainCents, basis + transfersIn);
  }

  const pending = pendingQuarters(quarters);

  const credited = quarters.filter(
    (quarter) => !awaitingCredit(quarter) && quarter.operationDates.length > 0,
  );
  const last = credited.at(-1);
  const coveredUntil = last ? monthKey(`${last.year}-${String(last.quarter * 3).padStart(2, "0")}-01`) : null;

  const units =
    input.movements.length === 0 ? null : sumUnits(input.movements.map((movement) => movement.units));
  const priced = input.movements
    .filter((movement) => movement.unitPrice !== null && movement.unitPriceDate !== null)
    .sort((a, b) => (a.unitPriceDate! < b.unitPriceDate! ? -1 : a.unitPriceDate! > b.unitPriceDate! ? 1 : 0));
  const lastPriced = priced.at(-1);

  const feesOf = (classes: readonly string[]) =>
    total(byClass(classes, input.operations), (operation) => operation.feesCents);
  // With no operation of its own, the fees are the ones Settings records, quarter by quarter.
  const estimated = transferred.map((quarter) => {
    const enrollment = transferredParts(quarter, input.operations).enrollmentCents;
    const flow = transferredFlow(quarter, fees, input.operations);
    const enrollmentFee = netOfFees(0n, enrollment, fees).feesCents;
    return { enrollment, enrollmentFee, associationFee: flow.feesCents - enrollmentFee };
  });
  const estimatedSum = (pick: (one: (typeof estimated)[number]) => Cents) =>
    estimated.reduce<Cents>((sum, one) => sum + pick(one), 0n);
  const feesEnrollmentCents = feesOf(["enrollment"]) + estimatedSum((one) => one.enrollmentFee);
  const feesAssociationCents =
    feesOf(["contribution", "voluntary"]) + estimatedSum((one) => one.associationFee);
  const feesOtherCents = feesOf(["transfer_in", "switch", "withdrawal", "other"]);
  return {
    value,
    accruedCents: quarters.reduce<Cents>((sum, quarter) => sum + (accruedTotal(quarter) ?? 0n), 0n),
    paidInCents: paidIn,
    enrollmentCents: total(byClass(["enrollment"]), gross) + estimatedSum((one) => one.enrollment),
    voluntaryCents: total(byClass(["voluntary"]), gross),
    transfersInCents: transfersIn,
    withdrawalsCents,
    feesCents: feesEnrollmentCents + feesAssociationCents + feesOtherCents,
    feesEnrollmentCents,
    feesAssociationCents,
    feesOtherCents,
    investedCents: total(input.operations, (operation) => operation.netCents),
    gainCents,
    gainBasisCents: basis,
    standsOnPayslips,
    gainFraction,
    gainReason,
    pendingCents: pending.reduce<Cents>((sum, quarter) => sum + quarter.cents, 0n),
    pending,
    transferredCents,
    coveredUntil,
    units,
    compartments: [...new Set(input.movements.map((movement) => movement.compartment))].sort(),
    lastPrice: lastPriced ? { price: lastPriced.unitPrice!, on: lastPriced.unitPriceDate! } : null,
    laterCents: total(later, gross),
  };
}

export interface BridgeLine {
  key:
    | "accrued"
    | "pending"
    | "enrollment"
    | "voluntary"
    | "other"
    | "paidIn"
    | "fees"
    | "invested"
    | "market"
    | "value";
  cents: Cents;
  total?: boolean;
}

/**
 * "Why the numbers differ?" (GC §12): accrued − not yet credited + enrolment (+ voluntary) = paid
 * in; − explicit fees = invested; + change in value = value. Whatever the payslips and the fund
 * do not explain is its own line ("other"), never hidden in a fee. `null` without a value.
 */
export function bridge(metrics: PensionMetrics): BridgeLine[] | null {
  if (metrics.value === null) return null;
  const explained =
    metrics.accruedCents - metrics.pendingCents + metrics.enrollmentCents + metrics.voluntaryCents;
  // The same paid-in the gain stands on, so the bridge ends where the header says it ends: for a
  // fund fed by payslips alone that is what the transfer schedule has carried, not a zero.
  const other = metrics.gainBasisCents - explained;
  // Only what was credited by the value's date bought units in it.
  const invested = metrics.gainBasisCents - metrics.feesEnrollmentCents - metrics.feesAssociationCents;
  const lines: BridgeLine[] = [
    { key: "accrued", cents: metrics.accruedCents },
    { key: "pending", cents: -metrics.pendingCents },
    { key: "enrollment", cents: metrics.enrollmentCents },
  ];
  if (metrics.voluntaryCents !== 0n) lines.push({ key: "voluntary", cents: metrics.voluntaryCents });
  if (other !== 0n) lines.push({ key: "other", cents: other });
  lines.push(
    { key: "paidIn", cents: metrics.gainBasisCents, total: true },
    { key: "fees", cents: invested - metrics.gainBasisCents },
    { key: "invested", cents: invested, total: true },
    { key: "market", cents: metrics.value.cents - invested },
    { key: "value", cents: metrics.value.cents, total: true },
  );
  return lines;
}

/** Closer than this to a statement or a valuation, a recomputation adds a stretch of nothing. */
const UNITS_POINT_MIN_DAYS = 3;

/**
 * Documented points of the value (GC §5): the statements and valuations, and — as a diagnostic
 * recomputation — the units held × the unit price on each price date, when every compartment held
 * has a price that day. No interpolation: between points the chart holds the last one.
 *
 * `values` holds documented readings only (funds-ux §5.2): `documentedEntries` is the filter.
 */
export function valuePoints(
  values: readonly { on: CivilDate; cents: Cents }[],
  movements: readonly MovementLike[],
): { on: CivilDate; cents: Cents; kind: "statement" | "units" }[] {
  const points = new Map<CivilDate, { on: CivilDate; cents: Cents; kind: "statement" | "units" }>();
  const dates = [
    ...new Set(movements.flatMap((movement) => (movement.unitPriceDate ? [movement.unitPriceDate] : []))),
  ].sort();
  for (const on of dates) {
    const held = new Map<string, bigint>();
    for (const movement of movements) {
      if (movement.unitPriceDate !== null && movement.unitPriceDate <= on) {
        held.set(movement.compartment, (held.get(movement.compartment) ?? 0n) + micro(movement.units));
      }
    }
    let cents = 0n;
    let complete = true;
    for (const [compartment, units] of held) {
      const price = movements.find(
        (movement) =>
          movement.compartment === compartment &&
          movement.unitPriceDate === on &&
          movement.unitPrice !== null,
      )?.unitPrice;
      if (!price) {
        complete = false;
        break;
      }
      // units × price, both in millionths → cents, half up.
      const product = units * micro(price);
      cents += (product + 5_000_000_000n) / 10_000_000_000n;
    }
    if (complete && held.size > 0) points.set(on, { on, cents, kind: "units" });
  }
  // A statement or a valuation wins over a recomputation of the same days: two points a day or two
  // apart only drew a stretch of 0,0 %.
  for (const on of points.keys()) {
    if (values.some((value) => Math.abs(daysBetween(value.on, on)) < UNITS_POINT_MIN_DAYS)) points.delete(on);
  }
  for (const value of values) points.set(value.on, { on: value.on, cents: value.cents, kind: "statement" });
  return [...points.values()].sort((a, b) => (a.on < b.on ? -1 : 1));
}

/** The last documented value at each month's end, held — `null` before the first. */
export function heldAt(
  points: readonly { on: CivilDate; cents: Cents }[],
  months: readonly MonthKey[],
): (Cents | null)[] {
  return months.map((month) => {
    const end = lastDayOfMonth(month);
    const last = points.filter((point) => point.on <= end).at(-1);
    return last ? last.cents : null;
  });
}

/**
 * Every payment into the fund, gross, with the day it landed: its own operations, and what the
 * transfer schedule has carried that no operation covers, each quarter at its own deadline with its
 * enrolment quotas — the same figure the "Paid in" tile shows (owner, 2026-09-20). A quarter that
 * has an operation is that operation, never both.
 */
export function paidInFlows(
  operations: readonly OperationLike[],
  quarters: readonly QuarterStatus[] = [],
  fees: PensionFees = NO_FEES,
): { on: CivilDate; chargedCents: Cents }[] {
  const inflows = operations.filter((operation) =>
    ["contribution", "enrollment", "voluntary", "transfer_in"].includes(operation.classification),
  );
  return [
    ...inflows.map((operation) => ({ on: enteredOn(operation), chargedCents: gross(operation) })),
    ...quarters
      .filter((quarter) => quarter.status === "transferred" && quarter.due !== null)
      .map((quarter) => ({
        on: quarter.due!,
        chargedCents: transferredFlow(quarter, fees, operations).grossCents,
      }))
      .filter((flow) => flow.chargedCents !== 0n),
  ];
}

/** What had gone in by the end of each month: the "paid in" line of the chart. */
export function paidInAt(
  operations: readonly OperationLike[],
  months: readonly MonthKey[],
  quarters: readonly QuarterStatus[] = [],
  fees: PensionFees = NO_FEES,
): Cents[] {
  const flows = paidInFlows(operations, quarters, fees);
  return months.map((month) => {
    const end = lastDayOfMonth(month);
    return flows.filter((flow) => flow.on <= end).reduce<Cents>((sum, flow) => sum + flow.chargedCents, 0n);
  });
}
