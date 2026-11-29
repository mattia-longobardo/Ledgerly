import { type CivilDate, type MonthKey, addMonths, monthKey, monthsApart } from "../../shared/dates";
import { type LeaveDayView, type ResidualBasis, type ResidualView, minuteWeight } from "./rules";

/*
 * What accrues, and what will be left on a day still to come (release N5.1,
 * `docs/design/timeoff-accrual.md`).
 *
 * The page is also where leave is planned, so "how much is left today" is half the answer: the
 * other half is what the months between now and the absence will add. Everything here is pure —
 * the query hands over what the payslips printed and the days booked, the screen asks for a date.
 * A forecast below zero is an ordinary answer and never an error.
 */

/** The days of a leave year (R5g: it may start in any month). */
export interface YearWindow {
  from: CivilDate;
  to: CivilDate;
}

/** What one payslip printed as MAT. for one kind: the year's running total, in hours. */
export interface AccruedReading {
  /** The payslip's own month. */
  period: MonthKey;
  accruedHours: number | null;
}

/** How much a month adds, and where the figure came from — the screen always says which. */
export interface AccrualRate {
  minutesPerMonth: number;
  /** `payslip`: read from the payslips' MAT.; `allowance`: the stated allowance over twelve. */
  source: "payslip" | "allowance";
}

/** How many month-to-month differences the rate is the mean of: a year of them. */
const RATE_MONTHS = 12;

/**
 * What one month grants (decision D1).
 *
 * MAT. is the year's running total: it grows every month and starts again in January. So the
 * month's own accrual is the difference from the payslip before it, and for January it is MAT.
 * itself. The rate is the mean of the last twelve such differences — the employer rounds, so two
 * neighbouring months can differ by a few minutes and the mean is what a year really grants. A
 * month with no payslip before it gives no difference and is left out; a difference below zero is
 * a correction, not an accrual, and is left out too.
 *
 * With no difference to read, the rate is the stated allowance over twelve months, and it says so.
 * With neither there is no rate at all: `null`, never a guess.
 */
export function monthlyRate(
  readings: readonly AccruedReading[],
  allowanceMinutes: number | null,
): AccrualRate | null {
  // The last payslip of a month wins: a rectification restates MAT. as it restates everything.
  const byMonth = new Map<MonthKey, number>();
  for (const one of readings) {
    if (one.accruedHours !== null) byMonth.set(monthKey(one.period), one.accruedHours);
  }

  const differences: number[] = [];
  for (const month of [...byMonth.keys()].sort()) {
    const accrued = byMonth.get(month) as number;
    const before = month.slice(5, 7) === "01" ? 0 : byMonth.get(addMonths(month, -1));
    if (before !== undefined && accrued >= before) differences.push(accrued - before);
  }

  const recent = differences.slice(-RATE_MONTHS);
  const meanHours = recent.reduce((sum, one) => sum + one, 0) / Math.max(recent.length, 1);
  if (meanHours > 0) return { minutesPerMonth: meanHours * 60, source: "payslip" };
  if (allowanceMinutes !== null && allowanceMinutes > 0) {
    return { minutesPerMonth: allowanceMinutes / 12, source: "allowance" };
  }
  return null;
}

/** The balance a forecast starts from. */
interface ForecastOpening {
  /** `payslip`: the RES. of the last applied payslip. `year`: an empty first of January. */
  source: "payslip" | "year";
  minutes: number;
  /** The last month whose accrual is already inside `minutes`: the months after it add theirs. */
  accruedThrough: MonthKey;
  /** The first day that is not inside `minutes` yet: the days from here on are subtracted. */
  spentFrom: CivilDate;
}

/**
 * Where a forecast starts (decisions D1, D4).
 *
 * The RES. of the last applied payslip, whatever year it is of: the balance at the end of that
 * payslip's month, with the days of the month before it counted. Nothing is reset at the turn of
 * the year — the whole balance goes on, as A.P. does on the January payslip.
 *
 * With no payslip at all the start is the first of January of the year shown, with nothing in it:
 * the year then fills at the rate of the stated allowance.
 */
export function forecastOpening(
  snapshot: { period: MonthKey; remainingHours: number } | null,
  window: YearWindow,
): ForecastOpening {
  if (snapshot !== null) {
    const period = monthKey(snapshot.period);
    return {
      source: "payslip",
      minutes: Math.round(snapshot.remainingHours * 60),
      accruedThrough: period,
      spentFrom: period,
    };
  }
  const first = window.from;
  return { source: "year", minutes: 0, accruedThrough: addMonths(monthKey(first), -1), spentFrom: first };
}

/** Everything a forecast of one kind is worked out from. The panel gets it as it is. */
export interface ForecastInput {
  rate: AccrualRate | null;
  opening: ForecastOpening;
  /** Every day of this kind from `opening.spentFrom` to the end of the year shown. */
  days: readonly LeaveDayView[];
  minutesPerDay: number;
}

/**
 * The months after `after` up to and including the month of `date`: the ones whose accrual counts
 * (D3, revised by PERS-753). The payslip that settles a day's use is the one of the month after it,
 * and that one already prints the day's own month as accrued — so leaving that month out warned of
 * an overdraft on 31 December that the year-end forecast, December included, did not have.
 */
function monthsEarned(after: MonthKey, date: CivilDate): number {
  return Math.max(0, monthsApart(after, monthKey(date)));
}

/**
 * The balance on a day still to come: the opening balance, plus what the months in between grant,
 * minus the days booked in between.
 *
 * A month's accrual counts for the days of that month (decision D3, revised by PERS-753): an
 * absence on 15 August is measured against what has accrued by the end of August. `accruedBefore` is the day the accrual is
 * read on — the first day of an absence — and `spentThrough` the last day whose bookings are
 * subtracted — its last day.
 *
 * `null` when there is no rate, and for a day before the opening: the balance of a day a payslip
 * has already counted is the payslip's business, not a forecast.
 */
export function forecastAt(
  input: ForecastInput,
  at: { accruedBefore: CivilDate; spentThrough: CivilDate },
): number | null {
  const { rate, opening, days, minutesPerDay } = input;
  if (rate === null || at.accruedBefore < opening.spentFrom) return null;

  const spent = days
    .filter((day) => day.on >= opening.spentFrom && day.on <= at.spentThrough)
    .reduce((sum, day) => sum + minuteWeight(day, minutesPerDay), 0);
  const earned = rate.minutesPerMonth * monthsEarned(opening.accruedThrough, at.accruedBefore);
  return Math.round(opening.minutes + earned - spent);
}

/** The forecast for the last day of a year, December's accrual included: what the year hands on. */
export function forecastAtYearEnd(input: ForecastInput, window: YearWindow): number | null {
  return forecastAt(input, { accruedBefore: window.to, spentThrough: window.to });
}

/** What a card says about the accrual of its kind. */
export interface AccrualView {
  rate: AccrualRate | null;
  /** The forecast for 31 December of the year shown; `null` when there is none to give. */
  yearEndMinutes: number | null;
  /** For a forecast that starts from a payslip: that payslip's month. */
  payslipPeriod: MonthKey | null;
  /**
   * `true` when the year shown has no payslip of its own and the forecast comes from an earlier
   * one (decision D6): the card then leads with the forecast, and says that it is one.
   */
  leads: boolean;
}

export function accrualView(input: ForecastInput, window: YearWindow, basis: ResidualBasis): AccrualView {
  const yearEndMinutes = forecastAtYearEnd(input, window);
  const fromPayslip = input.opening.source === "payslip";
  return {
    rate: input.rate,
    yearEndMinutes,
    payslipPeriod: fromPayslip && yearEndMinutes !== null ? input.opening.accruedThrough : null,
    leads: fromPayslip && yearEndMinutes !== null && basis !== "payslip",
  };
}

/** What a range of the panel does to the forecast of one kind, on the day the absence starts. */
interface ForecastChange {
  beforeMinutes: number;
  afterMinutes: number;
}

/**
 * The forecast before and after a range is written (U2).
 *
 * `shown` is the year on the screen for this kind, as it is and as the panel's preview leaves it;
 * the days of the years before it are not the panel's to change and stay as they are. `null` when
 * the day has no forecast, and for a range that starts in another year — its days are not shown.
 */
export function forecastChange(
  input: ForecastInput | undefined,
  range: { from: CivilDate; to: CivilDate },
  window: YearWindow,
  shown: { before: readonly LeaveDayView[]; after: readonly LeaveDayView[] },
): ForecastChange | null {
  const inside = (date: CivilDate) => date >= window.from && date <= window.to;
  if (input === undefined || !inside(range.from)) return null;
  const earlier = input.days.filter((day) => !inside(day.on));
  const at = { accruedBefore: range.from, spentThrough: range.to };
  const beforeMinutes = forecastAt({ ...input, days: [...earlier, ...shown.before] }, at);
  const afterMinutes = forecastAt({ ...input, days: [...earlier, ...shown.after] }, at);
  return beforeMinutes === null || afterMinutes === null ? null : { beforeMinutes, afterMinutes };
}

/* Going over what is left, and what will have accrued by then */

/** A kind whose booked days come to more than there was to spend. */
export interface Overdrawn {
  typeId: string;
  /** How far past zero, in minutes: always positive. */
  byMinutes: number;
  /** Which number it went past — the payslip's residual, or the stated allowance. */
  basis: ResidualBasis;
  /** For `payslip`: the month whose payslip printed the figure it went past. */
  snapshotPeriod: MonthKey | null;
  /**
   * The planned day the booking first outran what had accrued by it, when the accrual was worked
   * out. `null` when there was no rate to work it out with, and the plain year-end figure is all
   * the warning has to go on.
   */
  onDate: CivilDate | null;
}

interface OverdrawnInput {
  /** The residual the card shows, which decides whether there is anything to warn about. */
  view: ResidualView;
  /** The same forecast the card and the panel use: one rate on the whole page (decision D5). */
  forecast: ForecastInput;
  /** The payslip's carry-over, in minutes — part of what is available before a month accrues. */
  carriedMinutes: number;
  window: YearWindow;
  /** The planned days of this type in the year shown; the ones booked after the payslip, or against the allowance. */
  planned: readonly LeaveDayView[];
  /**
   * The taken days of this type in the year shown. On the allowance basis they are walked with
   * the planned ones: in a year with no payslip a day before today is taken (R5g decision 3 = A),
   * and a balance it overdraws is overdrawn all the same.
   */
  taken?: readonly LeaveDayView[];
}

/** The worst shortfall of a run of days, each measured against what had accrued by its own date. */
function worstShortfall(
  days: readonly LeaveDayView[],
  start: { minutes: number; accruedThrough: MonthKey },
  rate: AccrualRate,
  minutesPerDay: number,
): { byMinutes: number; onDate: CivilDate } | null {
  const inOrder = [...days].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  let consumed = 0;
  let worst: { byMinutes: number; onDate: CivilDate } | null = null;
  for (const day of inOrder) {
    consumed += minuteWeight(day, minutesPerDay);
    const earned = rate.minutesPerMonth * monthsEarned(start.accruedThrough, day.on);
    const short = consumed - (start.minutes + earned);
    // A minute either way is the rate's own arithmetic, not somebody booking a day they lack.
    if (short > 1 && (worst === null || short > worst.byMinutes)) {
      worst = { byMinutes: Math.round(short), onDate: day.on };
    }
  }
  return worst;
}

/**
 * Whether a kind has been booked past what was left — and past what will have accrued by the day
 * it is booked on.
 *
 * The plain check decides **whether** to warn: a residual that is still positive is not a problem,
 * and a residual nobody can compute (`unknown`) cannot be exceeded. When it does go negative the
 * plain figure asks the wrong question of a day in the future: a fortnight booked in August is not
 * spent against February's balance but against February's balance **plus** the months in between.
 * So the planned days are walked in date order, each against what has accrued by its own date, and
 * the warning reports the worst shortfall and the day it happened on.
 *
 * The accrual is the page's one rate (decision D5): a month's worth, counted for the days of that
 * month. Where there is no rate — no payslip to read it from and no stated allowance — the
 * year-end figure stands.
 *
 * Where the walk starts differs by basis, because the two figures mean different things:
 *
 *  - a payslip's RES. is already-accrued balance, so it opens the window as it stands and only the
 *    months **after** the one it was printed for add to it;
 *  - a stated allowance is the whole year at once, so it cannot open the window — it *is* the
 *    thing being spread. What opens it is the carry-over, less whatever a payslip has counted.
 *
 * A year with no payslip of its own, read from an earlier one (decision D6), is measured as the
 * card shows it: against the forecast, from that payslip on.
 */
export function overdrawn(typeId: string, input: OverdrawnInput): Overdrawn | null {
  const { view, forecast, carriedMinutes, window, planned } = input;
  const { rate, opening, minutesPerDay } = forecast;

  if (accrualView(forecast, window, view.basis).leads) {
    const yearEnd = forecastAtYearEnd(forecast, window) as number;
    if (yearEnd >= 0) return null;
    const worst = worstShortfall(
      forecast.days.filter((day) => day.on >= opening.spentFrom && day.on <= window.to),
      opening,
      rate as AccrualRate,
      minutesPerDay,
    );
    return worst && { typeId, basis: "payslip", snapshotPeriod: opening.accruedThrough, ...worst };
  }

  if (view.remainingMinutes === null) return null;
  // A payslip's residual is its RES. as printed (PERS-753): the days booked after it come off here.
  const plain =
    view.basis === "payslip" ? view.remainingMinutes - view.plannedMinutes : view.remainingMinutes;
  if (plain >= 0) return null;
  const flat: Overdrawn = {
    typeId,
    byMinutes: -plain,
    basis: view.basis,
    snapshotPeriod: view.snapshotPeriod,
    onDate: null,
  };
  if (rate === null) return flat;

  const start =
    view.basis === "payslip"
      ? {
          minutes: view.remainingMinutes,
          accruedThrough: monthKey(view.snapshotPeriod as MonthKey),
        }
      : { minutes: carriedMinutes, accruedThrough: addMonths(monthKey(window.from), -1) };
  const walked = view.basis === "payslip" ? planned : [...(input.taken ?? []), ...planned];
  const worst = worstShortfall(walked, start, rate, minutesPerDay);
  return worst && { ...flat, ...worst };
}
