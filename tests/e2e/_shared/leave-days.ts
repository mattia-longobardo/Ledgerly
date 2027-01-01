// tests/e2e/_shared/leave-days.ts — the days the Time off seed books, worked out from today: the seed
// (scripts/seed-e2e/timeoff.ts) writes them and the specs read them, so both follow one calendar.
import { addDays, dayOfWeek } from "@ledgerly/format/dates";
import { italianHolidays } from "../../../test/fixtures/holidays";

/**
 * The first bookable day at least `delta` days from `from`, walking the same way as `delta`.
 *
 * Milan's patron saint is left out as well: `holidays.spec.ts` subscribes this user to Milan's
 * calendar and then looks at 7 December, which must not be a day the seed happened to book — as it
 * was whenever the suite ran three weeks before it.
 */
export function workingDay(from: string, delta: number): string {
  const step = delta >= 0 ? 1 : -1;
  let date = addDays(from, delta);
  const closed = (on: string) =>
    [0, 6].includes(dayOfWeek(on)) ||
    italianHolidays(Number(on.slice(0, 4)), { month: 12, day: 7 }).some((one) => one.date === on);
  while (closed(date)) date = addDays(date, step);
  return date;
}

/**
 * The three days of the seed, all in the year of `on`, since the specs read the current year:
 * vacation two weeks back and three weeks ahead, ROL one week back. Near the turn of the year a
 * day that would cross it moves to the year's first or last working day, and ROL to the working
 * day before today. In the year's first days no working day of it is over yet: ROL then takes the
 * one after the first vacation, and a day that is not before `on` is planned, not taken.
 */
export function seededDays(on: string): { taken: string; planned: string; rol: string } {
  const year = Number(on.slice(0, 4));
  const inYear = (day: string) => Number(day.slice(0, 4)) === year;
  const pick = (delta: number, edge: string) =>
    inYear(workingDay(on, delta)) ? workingDay(on, delta) : edge;
  const taken = pick(-14, workingDay(`${year - 1}-12-31`, 1));
  const planned = pick(21, workingDay(`${year + 1}-01-01`, -1));
  const rol = [workingDay(on, -7), workingDay(on, -1)].find((day) => inYear(day) && day !== taken);
  return { taken, planned, rol: rol ?? workingDay(taken, 1) };
}
