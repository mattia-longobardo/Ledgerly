// What the Time off page says about the figures of `GET /timeoff/{year}`: every total arrives in
// minutes, and these are the only places they become something to read. Nothing here adds anything
// up: a sentence turns minutes into days and formats them.
import type { useTranslations } from "next-intl";
import type { timeoff } from "@ledgerly/api-contract/timeoff";
import type { RouteOutput } from "@ledgerly/api-client";
import { addMonths } from "@ledgerly/format/dates";
import { formatDate, NULL_DISPLAY, type UiLocale } from "@ledgerly/format/format";
import { nameOf } from "./kinds";

export type View = RouteOutput<typeof timeoff.getTimeOff>;
/** The residual and the forecast of one type with an allowance. */
type Balance = View["balances"][number];
type ResidualView = Balance["residual"];
type AccrualView = Balance["accrual"];
type Overdrawn = View["overdrawnByType"][number];
export type MonthGroup = View["months"][number];

/** What every sentence needs: the words of the module, the reader's language and a day's length. */
export interface Say {
  text: ReturnType<typeof useTranslations<"timeoff">>;
  locale: UiLocale;
  minutesPerDay: number;
}

export function formatNumber(value: number, locale: UiLocale): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

/** A minute total in days, with its unit: "2.5 d". */
export function daysOf(say: Say, minutes: number): string {
  return say.text("units.days", { amount: formatNumber(minutes / say.minutesPerDay, say.locale) });
}

/** A minute total as a card prints it: bare days, or the dash of a residual nobody can compute. */
export function bareDays(say: Say, minutes: number | null): string {
  return minutes === null ? NULL_DISPLAY : formatNumber(minutes / say.minutesPerDay, say.locale);
}

export const monthYear = (say: Say, month: string | null) => formatDate(month, "monthYear", say.locale);

/**
 * The one sentence that says where a residual came from — §7.9 asks for it on every card. The
 * allowance wording comes in two: a card with nothing carried over must not claim a carry-over.
 */
function basisNote(say: Say, residual: ResidualView, carriedMinutes: number): string {
  switch (residual.basis) {
    case "payslip":
      // The «Days left» card names the payslip; the card has nothing to add (PERS-753).
      return "";
    case "allowance":
      return carriedMinutes > 0 ? say.text("basis.allowance") : say.text("basis.allowanceOnly");
    case "unknown":
      return say.text("basis.unknown");
  }
}

/**
 * What a breached balance says. With an accrual behind it (N9) the sentence names the day the
 * booking outran it, because "you are two days over" is not actionable and "you are two days over
 * by 12 August" is: it says which days to move.
 */
export function overdrawnLine(say: Say, over: Overdrawn, types: View["types"]): string {
  const kind = nameOf(types, over.typeId);
  const amount = daysOf(say, over.byMinutes);
  if (over.onDate !== null) {
    const date = formatDate(over.onDate, "long", say.locale);
    return over.basis === "payslip"
      ? say.text("overdrawn.byDate", { kind, amount, date })
      : say.text("overdrawn.allowanceByDate", { kind, amount, date });
  }
  return over.basis === "payslip"
    ? say.text("overdrawn.payslip", { kind, amount, month: monthYear(say, over.snapshotPeriod) })
    : say.text("overdrawn.allowance", { kind, amount });
}

/**
 * What a card says about the accrual (release N5.1): the month's worth and the forecast for the end
 * of the year. A rate that is the allowance over twelve says that it is an estimate; a card with no
 * rate says why there is no forecast, where there is an allowance or a payslip to expect one from.
 */
function accrualNotes(say: Say, accrual: AccrualView, residual: ResidualView): string[] {
  if (accrual.rate === null) return residual.basis === "unknown" ? [] : [say.text("accrual.none")];
  const notes = [say.text("accrual.perMonth", { amount: daysOf(say, accrual.rate.minutesPerMonth) })];
  if (accrual.yearEndMinutes !== null) {
    notes.push(say.text("accrual.yearEnd", { amount: daysOf(say, accrual.yearEndMinutes) }));
  }
  if (accrual.rate.source === "allowance") notes.push(say.text("accrual.fromAllowance"));
  return notes;
}

/** How much of a bar one part fills: against the allowance, or against the total without one. */
export function shareOf(part: number, allowanceMinutes: number | null, totalMinutes: number): number {
  const whole = allowanceMinutes ?? totalMinutes;
  return whole <= 0 ? 0 : part / whole;
}

/**
 * What the cards of the types with an allowance have in common (PERS-753): the days of the year,
 * taken and planned, against the allowance, with the bar split between the two. What is left is
 * the «Days left» card's (`daysLeft`).
 */
export function cardOf(say: Say, { residual, allowanceMinutes, carriedMinutes, accrual }: Balance) {
  const { text } = say;
  const totalMinutes = residual.takenMinutes + residual.plannedMinutes;
  return {
    allowanceNote:
      allowanceMinutes === null ? "" : text("cards.perYear", { amount: daysOf(say, allowanceMinutes) }),
    value: bareDays(say, totalMinutes),
    valueUnit:
      allowanceMinutes === null
        ? text("cards.daysTaken")
        : text("cards.daysOf", { total: daysOf(say, allowanceMinutes) }),
    takenNote: text("cards.taken", { amount: daysOf(say, residual.takenMinutes) }),
    basisNote: accrual.leads ? "" : basisNote(say, residual, carriedMinutes),
    accrualNotes: accrualNotes(say, accrual, residual),
    takenShare: shareOf(residual.takenMinutes, allowanceMinutes, totalMinutes),
    plannedShare: shareOf(residual.plannedMinutes, allowanceMinutes, totalMinutes),
  };
}

/**
 * The «Days left» card (PERS-753): what each type has left as of the last payslip there is, of any
 * year — its RES. as printed — and the last month of use that payslip counts. A type no payslip
 * prints keeps the residual of the year shown (the allowance's, or none).
 */
export function daysLeft(view: View): {
  through: string | null;
  rows: { typeId: string; minutes: number | null }[];
} {
  let through: string | null = null;
  const rows = view.balances.map(({ typeId, residual, forecastInput }) => {
    const { opening } = forecastInput;
    if (opening.source !== "payslip") return { typeId, minutes: residual.remainingMinutes };
    const counted = addMonths(opening.accruedThrough, -1);
    if (through === null || counted > through) through = counted;
    return { typeId, minutes: opening.minutes };
  });
  return { through, rows };
}

/** The line beside the heading: the allowance of each type and what the years before left over. */
export function headline(say: Say, view: View): string {
  const { text } = say;
  return view.balances
    .flatMap((balance) => {
      const name = nameOf(view.types, balance.typeId);
      return [
        balance.allowanceMinutes === null
          ? null
          : text("header.typeDays", { amount: daysOf(say, balance.allowanceMinutes), name }),
        balance.carriedMinutes > 0
          ? text("header.carried", { days: daysOf(say, balance.carriedMinutes), name })
          : null,
      ];
    })
    .filter((one): one is string => one !== null)
    .join(" · ");
}

/** Minutes by type as one run of words, in the person's order: "2 d Vacation · 1 d ROL". */
function byTypeText(say: Say, types: View["types"], shares: readonly { typeId: string; minutes: number }[]) {
  if (shares.length === 0) return say.text("table.monthEmpty");
  return shares
    .map((share) =>
      say.text("table.typeAmount", { amount: daysOf(say, share.minutes), name: nameOf(types, share.typeId) }),
    )
    .join(" · ");
}

/** What a month's heading says: the payslip's count, what is written down, and what is planned. */
export function monthSummary(say: Say, month: MonthGroup, types: View["types"]): string {
  const { text } = say;
  const parts = [
    month.payrollByType === null
      ? text("table.monthNoPayroll")
      : text("table.monthPayroll", { amounts: byTypeText(say, types, month.payrollByType) }),
    text("table.monthRecorded", { amounts: byTypeText(say, types, month.recordedByType) }),
  ];
  if (month.plannedMinutes > 0)
    parts.push(text("table.monthPlanned", { amount: daysOf(say, month.plannedMinutes) }));
  if (month.missingMinutes > 0)
    parts.push(text("table.monthMissing", { amount: daysOf(say, month.missingMinutes) }));
  return parts.join(" · ");
}

/** The twelve months of the year, in full ("August") and short ("Aug"). */
export function monthNamesOf(year: number, locale: UiLocale): { long: string[]; short: string[] } {
  const first = (index: number) => `${year}-${String(index + 1).padStart(2, "0")}-01`;
  const months = Array.from({ length: 12 }, (_unused, index) => first(index));
  return {
    long: months.map((month) => formatDate(month, "monthYear", locale).split(" ")[0]),
    short: months.map((month) => formatDate(month, "month", locale)),
  };
}
