// The figures the Funds pages derive from a fund's rows (rewrite plan R3, PERS-537): pure, and on top of
// the engine of the period, so a page and `/api/v1` read one computation instead of each its own.
import { type CivilDate } from "../../../shared/dates";
import type { Cents } from "../../../shared/money";
import { contributionFee, periodFees, assetsCost } from "../fees";
import { feeValidOn } from "../../../shared/fees";
import type { FundLine, HomeFund } from "../home";
import { operationValuedOn, transferredParts } from "../pension/metrics";
import type { Operation } from "../pension/operations";
import { enteredOn } from "../pension/reconcile";
import { type FundPeriod, type MoneyOrigin, onTheWay } from "../period";
import type { FundDetail } from "./detail";
import { hasPayrollCalendar } from "./lists";
import { competencePeriod, periodStart, periodsPerYear, type SourceKind } from "../sources";
import { competenceOn, inPeriod } from "../tabs";

/** Where a line of the register came from, as its badge says it. */
export type OperationOrigin = "payroll" | "rule" | "manual" | "import";

const ORIGIN_OF_KIND: Record<SourceKind, OperationOrigin> = {
  payroll: "payroll",
  bank_debit: "rule",
  manual: "manual",
};

/**
 * The origin of an operation: the kind of the source it belongs to, when it has one — a payslip
 * contribution written by hand belongs to the payslip source —, otherwise who wrote it.
 */
export function operationOrigin(
  operation: { source: OperationOrigin | string; sourceId: string | null },
  sources: readonly { id: string; kind: SourceKind }[],
): OperationOrigin {
  const source = operation.sourceId === null ? null : sources.find((one) => one.id === operation.sourceId);
  if (source) return ORIGIN_OF_KIND[source.kind];
  return operation.source === "import" ? "import" : operation.source === "rule" ? "rule" : "manual";
}

interface Amounts {
  classification: string;
  workerCents: Cents;
  employerCents: Cents;
  tfrCents: Cents;
  otherCents: Cents;
}

/** What an operation moved across the fund's boundary, gross: an exit is money out, so it is negative. */
export function operationGross(operation: Amounts): Cents {
  const gross = operation.workerCents + operation.employerCents + operation.tfrCents + operation.otherCents;
  return operation.classification === "withdrawal" && gross > 0n ? -gross : gross;
}

/** What the voluntary contributions of some operations add up to: the part of "you" paid outside the payslip. */
export function voluntaryCents(operations: readonly Amounts[]): Cents {
  return operations
    .filter((operation) => operation.classification === "voluntary")
    .reduce<Cents>((sum, operation) => sum + operation.workerCents, 0n);
}

type OriginPart = "you" | "employer" | "tfr" | "voluntary" | "other";

/**
 * Of whom the money is, one part per line and the empty ones left out. The voluntary payments are
 * taken out of "you": they are yours, and they did not come from the payslip.
 */
export function originParts(origin: MoneyOrigin, voluntary: Cents): { key: OriginPart; cents: Cents }[] {
  const parts: { key: OriginPart; cents: Cents }[] = [
    { key: "you", cents: origin.youCents - voluntary },
    { key: "employer", cents: origin.employerCents },
    { key: "tfr", cents: origin.tfrCents },
    { key: "voluntary", cents: voluntary },
    { key: "other", cents: origin.otherCents },
  ];
  return parts.filter((part) => part.cents !== 0n);
}

/** «Who paid in»: the parts with money, each with its share of what was paid in (0 when nothing was). */
export const originShares = (origin: MoneyOrigin, voluntary: Cents, paidInCents: Cents) =>
  originParts(origin, voluntary)
    .filter((part) => part.cents > 0n)
    .map((part) => ({ ...part, share: paidInCents > 0n ? Number(part.cents) / Number(paidInCents) : 0 }));

/** The operations of a fund in a period, in the register's order. */
export const operationsIn = (detail: Pick<FundDetail, "operations">, period: FundPeriod): Operation[] =>
  detail.operations.filter((operation) => inPeriod(operation.operationDate, period));

/**
 * The voluntary payments of some funds that their periods' values see: the part of "you" the KPI and
 * «Who paid in» take apart. The flows of the paid-in, `(s, a(p)]` by the day each entered (PERS-994).
 */
export function voluntaryIn(
  lines: readonly Pick<FundLine, "fund" | "measure">[],
  detailOf: ReadonlyMap<string, Pick<FundDetail, "operations" | "movements">>,
): Cents {
  return lines.reduce<Cents>((sum, line) => {
    const detail = detailOf.get(line.fund.id);
    const { start, end } = line.measure;
    if (detail === undefined || start === null || end === null) return sum;
    const seen = detail.operations.filter((operation) => {
      const movements = detail.movements.filter((movement) => movement.operationId === operation.id);
      const day = enteredOn({ ...operation, valuedOn: operationValuedOn(movements) });
      return day > start.on && day <= end.on;
    });
    return sum + voluntaryCents(seen);
  }, 0n);
}

/** The first day money went in, across some funds; `null` when none ever did. */
export const firstPaidOn = (funds: readonly Pick<HomeFund, "flows">[]): CivilDate | null =>
  funds
    .flatMap((fund) => fund.flows.filter((flow) => flow.chargedCents > 0n).map((flow) => flow.on))
    .sort()[0] ?? null;

/** The first documented value, across some funds; `null` when none was ever read. */
export const firstValueOn = (funds: readonly Pick<HomeFund, "points">[]): CivilDate | null =>
  funds.flatMap((fund) => fund.points.map((point) => point.on)).sort()[0] ?? null;

/** A fund's newest documented value, whatever its date. */
export const newestPoint = (fund: Pick<HomeFund, "points">): { on: CivilDate; cents: Cents } | null =>
  [...fund.points].sort((left, right) => (left.on < right.on ? 1 : -1))[0] ?? null;

/**
 * The note under the «Accrued» KPI: the first fund of the period with money accrued, and the latest
 * day its accrued months of the span are due. `null` when no fund accrued anything.
 */
export function accruedNote(
  lines: readonly FundLine[],
  span: { from: CivilDate; to: CivilDate },
): { fundId: string; dueOn: CivilDate | null } | null {
  const fund = lines.find((line) => line.accruedCents !== 0n)?.fund;
  if (fund === undefined) return null;
  const dueOn = fund.accrued
    .filter((line) => line.on >= span.from && line.on <= span.to)
    .map((line) => line.dueOn)
    .filter((due) => due !== null)
    .sort()
    .at(-1);
  return { fundId: fund.id, dueOn: dueOn ?? null };
}

/** The Overview's «Recent»: the last five operations of the period that moved money, newest first. */
export const recentOperations = (operations: readonly Operation[], count = 5): Operation[] =>
  operations
    .filter((operation) => operationGross(operation) !== 0n)
    .reverse()
    .slice(0, count);

const add = <T>(rows: readonly T[], pick: (row: T) => Cents | null) =>
  rows.reduce<Cents>((sum, row) => sum + (pick(row) ?? 0n), 0n);

/**
 * The total row of the register: the payslip's components without the voluntary payments, which
 * have their own column; «other» with an exit's sign; the fees as a positive cost.
 */
export function registerTotals(rows: readonly Operation[]) {
  const voluntary = (one: Operation) => one.classification === "voluntary";
  const part = (one: Operation, cents: Cents) => (voluntary(one) ? null : cents);
  return {
    workerCents: add(rows, (one) => part(one, one.workerCents)),
    employerCents: add(rows, (one) => part(one, one.employerCents)),
    tfrCents: add(rows, (one) => part(one, one.tfrCents)),
    voluntaryCents: add(rows, (one) => (voluntary(one) ? one.workerCents : null)),
    otherCents: add(rows, (one) => (one.classification === "withdrawal" ? -one.otherCents : one.otherCents)),
    feesCents: add(rows, (one) => one.feesCents),
    netCents: add(rows, (one) => one.netCents),
  };
}

/**
 * The day a payslip counts on (PERS-994): the day of the transfer that covers it, so a period's payslips
 * add up to what was paid into the fund in it; one taken as paid with no transfer recorded yet, on its
 * deadline, the day its estimate counts from; one not yet due, on its own month.
 * shortcut: a quarter paid in more transfers counts on the first one; upgrade if one ever spans periods.
 */
const payslipOn = ({ competence, quarter }: Pick<FundDetail["months"][number], "competence" | "quarter">) =>
  quarter?.operationDates[0] ?? (estimated(quarter) ? quarter!.due! : null) ?? competenceOn(competence);

/** A quarter taken as paid at its deadline with no transfer recorded: the fund's flows estimate it. */
const estimated = (quarter: FundDetail["months"][number]["quarter"]): boolean =>
  quarter !== null &&
  quarter !== undefined &&
  quarter.status === "transferred" &&
  quarter.due !== null &&
  quarter.operationDates.length === 0;

/**
 * The payslips of the period and their reconciliation with the register (PERS-994): the payslips the
 * fund received, plus the enrolment fees (not in a payslip's components), plus what else differs,
 * are the register's total. What is accrued and not yet due is paid in nowhere: its own line, out of it.
 */
export function payslipLines(
  detail: Pick<FundDetail, "months" | "payroll" | "operations">,
  period: FundPeriod,
) {
  const accrual = detail.payroll?.period ?? "quarter";
  const lines = detail.months
    .filter((month) => inPeriod(payslipOn(month), period))
    .map(({ competence, quarter }) => ({
      competence,
      quarter,
      index: competencePeriod(competence, accrual),
      totalCents:
        (competence.workerCents ?? 0n) + (competence.employerCents ?? 0n) + (competence.tfrCents ?? 0n),
    }));
  const counted = lines.filter((line) => line.quarter?.status !== "accrued_not_due");
  const operations = operationsIn(detail, period);
  const totalCents = add(counted, (line) => line.totalCents);
  // Paid as far as the fund's flows know, before its transfer is recorded: the same estimate, on the
  // same day, as `fundFlows` (`transferredParts`), so the tab and the paid-in never part ways.
  const quarters = [...new Set(detail.months.flatMap(({ quarter }) => (quarter ? [quarter] : [])))].filter(
    (quarter) => quarter.status === "transferred" && quarter.due !== null && inPeriod(quarter.due, period),
  );
  const parts = quarters.map((quarter) => transferredParts(quarter, detail.operations));
  const estimatedEnrollment = add(parts, (part) => part.enrollmentCents);
  const estimatedCents = add(parts, (part) => part.contributionCents) + estimatedEnrollment;
  const contributionsCents = add(operations, operationGross) + estimatedCents;
  const enrollmentCents =
    add(operations, (one) => (one.classification === "enrollment" ? operationGross(one) : null)) +
    estimatedEnrollment;
  return {
    lines,
    totals: {
      workerCents: add(counted, (line) => line.competence.workerCents),
      employerCents: add(counted, (line) => line.competence.employerCents),
      tfrCents: add(counted, (line) => line.competence.tfrCents),
      totalCents,
      enrollmentCents,
      // Voluntary payments, transfers, exits, a credit that differs from its payslips.
      otherCents: contributionsCents - totalCents - enrollmentCents,
      contributionsCents,
      estimatedCents,
      notDueCents: add(lines, (line) => (counted.includes(line) ? 0n : line.totalCents)),
    },
  };
}

/** More than any contribution: the fees "on each contribution" are read as amounts, whatever is charged. */
const ANY_AMOUNT: Cents = 1_000_000_000_000n;

type SetupDetail = Pick<FundDetail, "fund" | "payroll" | "sources" | "fees" | "competences" | "quarters">;

/** The fee each kind of contribution starts with: what the fund's list of fees says today. */
function defaultFees({ payroll, sources, fees }: SetupDetail, todayOn: CivilDate) {
  const amounts = fees.filter((fee) => fee.rate === null);
  // A voluntary payment written by hand costs what the recurring debit costs, as it always has.
  const debit = sources.find((source) => source.kind === "bank_debit" && source.state === "active");
  const byHand = debit ?? sources.find((source) => source.kind === "manual") ?? null;
  const feeOf = (sourceId: string | null) =>
    contributionFee(amounts, { on: todayOn, chargedCents: ANY_AMOUNT, sourceId }) ?? 0n;
  return {
    voluntaryFeeCents: feeOf(byHand?.id ?? null),
    payrollFeeCents:
      payroll === null
        ? 0n
        : feeOf(payroll.source.id) +
          periodFees(fees, { sourceId: payroll.source.id, period: payroll.period, on: todayOn }).quarterCents,
  };
}

/** The periods a payslip contribution can be for, newest first: none without a payslip source. */
function periodChoices({ fund, payroll, competences }: SetupDetail, todayOn: CivilDate) {
  const periods: { year: number; index: number }[] = [];
  if (payroll === null) return periods;
  const firstYear = Math.min(Number(fund.startOn.slice(0, 4)), ...competences.map((one) => one.year));
  for (let year = Number(todayOn.slice(0, 4)); year >= firstYear; year -= 1) {
    for (let index = periodsPerYear(payroll.period); index >= 1; index -= 1) {
      if (periodStart(year, index, payroll.period) <= todayOn) periods.push({ year, index });
    }
  }
  return periods;
}

/**
 * What «Record contribution» opens with (§8.1): the kind, the fee the fund's list of fees says for
 * each kind, the periods a payslip contribution can be for (newest first), and the oldest period
 * still on its way.
 */
export function contributionDefaults(detail: SetupDetail, todayOn: CivilDate) {
  const pending = hasPayrollCalendar(detail)
    ? [...onTheWay(detail.quarters).quarters].sort(
        (left, right) => left.year - right.year || left.quarter - right.quarter,
      )[0]
    : undefined;
  return {
    // A voluntary contribution is a movement into the fund's account, written in Expenses (PERS-821).
    kind: "payroll" as const,
    ...defaultFees(detail, todayOn),
    periods: periodChoices(detail, todayOn),
    pending: pending === undefined ? null : { year: pending.year, index: pending.quarter },
  };
}

/**
 * What the fees on the assets cost in a year, estimated on the fund's last value (Settings, fees):
 * `none` with no such fee in force today, `needs_value` with no value to estimate on.
 */
export function assetsEstimate(detail: Pick<FundDetail, "fees" | "metrics">, todayOn: CivilDate) {
  const value = detail.metrics.value;
  const onAssets = detail.fees.some(
    (fee) => fee.basis === "on_assets" && fee.rate !== null && feeValidOn(fee, todayOn),
  );
  const cost = value === null ? null : assetsCost(detail.fees, value.cents, todayOn);
  if (!onAssets) return { state: "none" as const, cost: null, value: null };
  if (value === null || cost === null) return { state: "needs_value" as const, cost: null, value: null };
  return { state: "estimated" as const, cost, value };
}

/**
 * What the gain chart reads off its bars (funds-ux §6): the running total from zero, the best and the
 * worst bar, and the factor that turns money into the share of the period's return (Modified Dietz:
 * an interval's gain over the period's capital, so the bars add up to the rate). A gap stays a gap;
 * `scale` is `null` when the period has no rate or no gain to read the capital from.
 */
export function gainChart(totals: readonly (Cents | null)[], totalCents: Cents | null, rate: number | null) {
  let running: Cents = 0n;
  const cumulative = totals.map((cents) => (cents === null ? null : (running += cents)));
  let best = -1;
  let worst = -1;
  totals.forEach((cents, index) => {
    if (cents === null) return;
    if (best < 0 || cents > totals[best]!) best = index;
    if (worst < 0 || cents < totals[worst]!) worst = index;
  });
  const scale =
    totalCents === null || rate === null || totalCents === 0n || rate === 0
      ? null
      : rate / Number(totalCents);
  return { cumulative, best: best < 0 ? null : best, worst: worst < 0 ? null : worst, scale };
}
