import {
  addDays,
  addMonths,
  type CivilDate,
  lastDayOfMonth,
  type MonthKey,
  monthKey,
} from "../../../shared/dates";
import type { Cents } from "../../../shared/money";
import {
  type AccrualPeriod,
  competencePeriod,
  type DueCalendar,
  dueOn,
  monthsPerPeriod,
  periodStart,
} from "../sources";
import {
  type Component,
  type Decision,
  type OperationClass,
  type OperationSource,
  quarterKey,
} from "./rules";

/**
 * Reconciliation (spec §7.7; GC §10–11; plan F6 §3.4.6): what the payslips accrued for each quarter
 * against what the fund credited for it, component by component, many to many. Pure: the caller
 * reads the rows and today's date.
 */

export type Status =
  "accrued_not_due" | "transferred" | "present" | "invested" | "reconciled" | "discrepancy" | "incomplete";

/** Why a quarter's data is incomplete: a payslip of its own is missing. The fund's exports are
 * never a reason: past its deadline a quarter accrued in full reads `transferred` (owner, 2026-11-29). */
type IncompleteReason = "missing_payslip";

export interface CompetenceLike {
  id: string;
  year: number;
  quarter: number;
  payrollPeriod: CivilDate | null;
  workerCents: Cents | null;
  employerCents: Cents | null;
  tfrCents: Cents | null;
  workerEnrollmentCents: Cents | null;
  employerEnrollmentCents: Cents | null;
}

export interface OperationLike {
  id: string;
  classification: OperationClass;
  competenceYear: number | null;
  competenceQuarter: number | null;
  operationDate: CivilDate;
  workerCents: Cents;
  employerCents: Cents;
  tfrCents: Cents;
  otherCents: Cents;
  feesCents: Cents;
  netCents: Cents;
  /** Units bought, summed over its movements, as decimal text ("30.427"); "0" when none. */
  units: string;
  /** Who wrote it; an operation the job found among the movements is the plan at work. */
  source?: OperationSource;
  /** True while nobody has said what it cost: `feesCents` is then 0 and not a fee. */
  feesUnknown?: boolean;
  /** The day its units were priced, when every one of them has it: see {@link enteredOn}. */
  valuedOn?: CivilDate | null;
}

/**
 * The day an operation's money is inside the fund's value: the day its units were priced, which can
 * be weeks after the operation (paid on 01/11, priced on 30/11). Dated by the operation, a
 * value read on 01/11 was measured against money not in it yet: that month read −27 % and the next
 * +37 % (owner, 2026-12-12). Without priced units, the operation's own day.
 */
export function enteredOn(operation: Pick<OperationLike, "operationDate" | "valuedOn">): CivilDate {
  const valued = operation.valuedOn ?? null;
  return valued !== null && valued > operation.operationDate ? valued : operation.operationDate;
}

interface DecisionLike {
  year: number;
  quarter: number;
  component: Component;
  decision: Decision;
  differenceCents: Cents;
  note: string;
}

export interface ReconcileInput {
  competences: readonly CompetenceLike[];
  operations: readonly OperationLike[];
  decisions: readonly DecisionLike[];
  /** The span one transfer is for: the periods below are quarters or months. */
  period: AccrualPeriod;
  /** When a period's transfer is due; with no due dates nothing is ever late. */
  calendar: DueCalendar;
  toleranceDays: number;
  today: CivilDate;
}

export interface ComponentStatus {
  component: Component;
  /** `null` when no payslip of the quarter is known. */
  accruedCents: Cents | null;
  /** `null` when no operation of the quarter is known. */
  creditedCents: Cents | null;
  /** Credited − accrued, when both are known. */
  differenceCents: Cents | null;
  status: Status;
  /** The reviewer's word, when it still matches the difference. */
  decision: DecisionLike | null;
  competenceIds: string[];
  operationIds: string[];
}

export interface QuarterStatus {
  year: number;
  /** The period within its year: a quarter, or a month for a source that accrues by month. */
  quarter: number;
  due: CivilDate | null;
  /** The due date plus the display tolerance: before it, a missing credit is not late. */
  toleranceUntil: CivilDate | null;
  status: Status;
  reason: IncompleteReason | null;
  components: ComponentStatus[];
  /** The ordinary months of the quarter whose payslip is expected by now but missing. */
  missingMonths: MonthKey[];
  /** The contribution operations of the quarter, their dates, fees, net and units. */
  operationDates: CivilDate[];
  feesCents: Cents;
  netCents: Cents;
  invested: boolean;
}

const MAIN: readonly Component[] = ["worker", "employer", "tfr"];

/** Worst first: the quarter shows the most urgent of its components. */
const SEVERITY: readonly Status[] = [
  "discrepancy",
  "incomplete",
  "accrued_not_due",
  "transferred",
  "present",
  "invested",
  "reconciled",
];

function sum(values: readonly (Cents | null)[]): Cents {
  return values.reduce<Cents>((total, value) => total + (value ?? 0n), 0n);
}

function accruedOf(component: Component, competence: CompetenceLike): Cents | null {
  switch (component) {
    case "worker":
      return competence.workerCents;
    case "employer":
      return competence.employerCents;
    case "tfr":
      return competence.tfrCents;
    case "enrollment":
      return sum([competence.workerEnrollmentCents, competence.employerEnrollmentCents]);
  }
}

function creditedOf(component: Component, operation: OperationLike): Cents {
  switch (component) {
    case "worker":
      return operation.workerCents;
    case "employer":
      return operation.employerCents;
    case "tfr":
      return operation.tfrCents;
    case "enrollment":
      return operation.workerCents + operation.employerCents + operation.tfrCents + operation.otherCents;
  }
}

function hasUnits(units: string): boolean {
  return /[1-9]/.test(units);
}

/** Every quarter a payslip or a contribution speaks of, oldest first. */
export function reconcile(input: ReconcileInput): QuarterStatus[] {
  const keys = new Map<string, { year: number; quarter: number }>();
  const periodOf = (competence: CompetenceLike) => competencePeriod(competence, input.period);
  for (const competence of input.competences) {
    keys.set(quarterKey(competence.year, periodOf(competence)), {
      year: competence.year,
      quarter: periodOf(competence),
    });
  }
  const credits = input.operations.filter(
    (operation) =>
      (operation.classification === "contribution" || operation.classification === "enrollment") &&
      operation.competenceYear !== null &&
      operation.competenceQuarter !== null,
  );
  for (const operation of credits) {
    const year = operation.competenceYear!;
    const quarter = operation.competenceQuarter!;
    keys.set(quarterKey(year, quarter), { year, quarter });
  }

  // The payslips expected by now: every month from the first one known whose month has ended.
  const periods = input.competences.flatMap((competence) =>
    competence.payrollPeriod ? [competence.payrollPeriod] : [],
  );
  const firstMonth = periods.length > 0 ? monthKey([...periods].sort()[0]) : null;
  const known = new Set(periods.map((period) => monthKey(period)));

  return [...keys.values()]
    .sort((a, b) => a.year - b.year || a.quarter - b.quarter)
    .map(({ year, quarter }) => {
      const due = dueOn(year, quarter, input.period, input.calendar);
      const toleranceUntil = due === null ? null : addDays(due, input.toleranceDays);
      const competences = input.competences.filter(
        (competence) => competence.year === year && periodOf(competence) === quarter,
      );
      const operations = credits.filter(
        (operation) => operation.competenceYear === year && operation.competenceQuarter === quarter,
      );
      const contributions = operations.filter((operation) => operation.classification === "contribution");
      const enrollments = operations.filter((operation) => operation.classification === "enrollment");

      const missingMonths: MonthKey[] = [];
      if (firstMonth !== null) {
        const start: MonthKey = periodStart(year, quarter, input.period);
        for (let offset = 0; offset < monthsPerPeriod(input.period); offset += 1) {
          const month = addMonths(start, offset);
          if (month >= firstMonth && lastDayOfMonth(month) < input.today && !known.has(month)) {
            missingMonths.push(month);
          }
        }
      }
      // From the deadline on the accrued money is taken as paid in (PERS-994): the estimate counts from
      // that day, so a value read after it does not show the money as a gain. The tolerance is the
      // span the page still waits for the credit to appear in an export, and decides nothing here.
      const isDue = due !== null && input.today >= due;
      const invested = contributions.some((operation) => hasUnits(operation.units));

      const componentStatus = (component: Component): ComponentStatus => {
        const pool = component === "enrollment" ? enrollments : contributions;
        const accrued =
          competences.length === 0 ? null : sum(competences.map((one) => accruedOf(component, one)));
        const credited =
          pool.length === 0 ? null : sum(pool.map((operation) => creditedOf(component, operation)));
        const difference = accrued !== null && credited !== null ? credited - accrued : null;
        const recorded = input.decisions.find(
          (decision) =>
            decision.year === year && decision.quarter === quarter && decision.component === component,
        );
        const decision =
          recorded && difference !== null && recorded.differenceCents === difference ? recorded : null;
        let status: Status;
        if (credited !== null) {
          if (accrued === null)
            status = pool.some((operation) => hasUnits(operation.units)) ? "invested" : "present";
          else if (missingMonths.length > 0) status = "incomplete";
          else if (difference === 0n) status = "reconciled";
          else if (decision?.decision === "accepted_difference") status = "reconciled";
          else status = "discrepancy";
        } else if ((accrued ?? 0n) === 0n) {
          // Nothing accrued, nothing credited: there is nothing to wait for.
          status = missingMonths.length > 0 ? "incomplete" : "reconciled";
        } else if (!isDue) status = "accrued_not_due";
        // Past the deadline the accrued money is taken as paid in, whatever the fund's exports show
        // yet: the schedule in Settings says when it leaves, and nothing waits for the credit to be
        // added (owner, 2026-09-20 and 2026-11-29).
        else status = missingMonths.length > 0 ? "incomplete" : "transferred";
        return {
          component,
          accruedCents: accrued,
          creditedCents: credited,
          differenceCents: difference,
          status,
          decision,
          competenceIds: competences.map((one) => one.id),
          operationIds: pool.map((operation) => operation.id),
        };
      };

      const components = [...MAIN, "enrollment" as const]
        .map(componentStatus)
        .filter(
          (one) => one.component !== "enrollment" || one.accruedCents !== 0n || one.creditedCents !== null,
        );
      const worst =
        SEVERITY.find((status) => components.some((one) => one.status === status)) ?? "reconciled";
      let reason: IncompleteReason | null = null;
      if (components.some((one) => one.status === "incomplete")) reason = "missing_payslip";
      return {
        year,
        quarter,
        due,
        toleranceUntil,
        status: worst,
        reason,
        components,
        missingMonths,
        operationDates: [...new Set(contributions.map((operation) => operation.operationDate))].sort(),
        feesCents: sum(contributions.map((operation) => operation.feesCents)),
        netCents: sum(contributions.map((operation) => operation.netCents)),
        invested,
      };
    });
}

/** A quarter's accrued total, the three main components (enrolment apart, GC §8.2). */
export function accruedTotal(quarter: QuarterStatus): Cents | null {
  const main = quarter.components.filter((one) => MAIN.includes(one.component));
  if (main.every((one) => one.accruedCents === null)) return null;
  return sum(main.map((one) => one.accruedCents));
}

/** True while nothing was credited for the quarter yet: its accrued amount is still to come. */
export function awaitingCredit(quarter: QuarterStatus): boolean {
  return quarter.components
    .filter((one) => MAIN.includes(one.component))
    .every((one) => one.creditedCents === null);
}

/** A quarter accrued in the payslips and not yet in the fund. */
export interface PendingQuarter {
  year: number;
  quarter: number;
  due: CivilDate | null;
  cents: Cents;
}

/**
 * "Still to be credited" is what is genuinely still on its way: a quarter not yet due, or one
 * whose export should have shown a credit and did not. A quarter past its deadline with no export
 * to check it against has left as far as anything here knows (`transferred`), so counting it as
 * pending would keep the whole history waiting for ever (owner, 2026-09-20).
 */
export function pendingQuarters(quarters: readonly QuarterStatus[]): PendingQuarter[] {
  return quarters
    .filter((quarter) => awaitingCredit(quarter) && quarter.status !== "transferred")
    .map((quarter) => ({
      year: quarter.year,
      quarter: quarter.quarter,
      due: quarter.due,
      cents: accruedTotal(quarter) ?? 0n,
    }))
    .filter((quarter) => quarter.cents !== 0n);
}

export { MAIN as MAIN_COMPONENTS };
