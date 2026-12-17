// scripts/seed-e2e/timeoff.ts — the users and the data of the flow `timeoff` (tests/e2e/timeoff/).
import { saveLeaveDay, saveTypeAllowance } from "@domain/modules/timeoff/service";
import { oldLeaveTypes } from "../../test/leave-types";
import { today } from "@domain/shared/dates";
import { contextOf, workingDay } from "./common";

/**
 * Time off (F7): the year's allowance and three days off in it — one taken, one planned, and half
 * a day of ROL — so the cards, the calendar and both table filters all have something to show.
 * The dates are worked out from today so the seed does not go stale, and stay in today's year
 * (`seededDays`); only working days are booked: the service refuses anything else.
 */
export async function seedTimeOff(email: string): Promise<void> {
  const ctx = await contextOf(email);
  const on = today(ctx.timeZone);
  const year = Number(on.slice(0, 4));
  // Days for both kinds since N9, and no carry-over to state: that one comes from the payslip.
  const types = await oldLeaveTypes(ctx);
  await saveTypeAllowance(ctx, types.vacation, year, { days: 26 });
  await saveTypeAllowance(ctx, types.rol, year, { days: 4 });
  const days = seededDays(on);
  await saveLeaveDay(ctx, { from: days.taken, typeId: types.vacation, fraction: 1 });
  await saveLeaveDay(ctx, { from: days.planned, typeId: types.vacation, fraction: 1 });
  await saveLeaveDay(ctx, { from: days.rol, typeId: types.rol, fraction: 0.5 });
}

/**
 * The three days of the seed, all in the year of `on`, since the specs read the current year:
 * vacation two weeks back and three weeks ahead, ROL one week back. Near the turn of the year a
 * day that would cross it moves to the year's first or last working day, and ROL to the working
 * day before today.
 * shortcut: on the year's first and last working days there is no room, so a day still crosses.
 */
export function seededDays(on: string): { taken: string; planned: string; rol: string } {
  const year = Number(on.slice(0, 4));
  const inYear = (day: string) => Number(day.slice(0, 4)) === year;
  const pick = (delta: number, edge: string) =>
    inYear(workingDay(on, delta)) ? workingDay(on, delta) : edge;
  const taken = pick(-14, workingDay(`${year - 1}-12-31`, 1));
  const planned = pick(21, workingDay(`${year + 1}-01-01`, -1));
  const week = workingDay(on, -7);
  return { taken, planned, rol: inYear(week) && week !== taken ? week : workingDay(on, -1) };
}
