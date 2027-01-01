import { addDays } from "@ledgerly/format/dates";
import { describe, expect, it } from "vitest";
import { seededDays } from "../tests/e2e/_shared/leave-days";

// The Time off specs read the current year only: the seed's three days must stay in it whatever
// the day the suite runs (tests/e2e/_shared/leave-days.ts).
describe("the days of the Time off seed", () => {
  const cases: [string, { taken: string; planned: string; rol: string }][] = [
    ["2026-06-17", { taken: "2026-06-03", planned: "2026-07-08", rol: "2026-06-10" }],
    ["2026-12-17", { taken: "2026-12-03", planned: "2026-12-31", rol: "2026-12-10" }],
    ["2026-12-29", { taken: "2026-12-15", planned: "2026-12-31", rol: "2026-12-22" }],
    ["2027-01-08", { taken: "2027-01-04", planned: "2027-01-29", rol: "2027-01-07" }],
    ["2027-01-13", { taken: "2027-01-04", planned: "2027-02-03", rol: "2027-01-05" }],
  ];
  it.each(cases)("on %s: taken and ROL before today, planned after, all in the year", (on, days) => {
    expect(seededDays(on)).toEqual(days);
  });

  it.each([
    ["2027-01-01", { taken: "2027-01-04", planned: "2027-01-22", rol: "2027-01-05" }],
    ["2027-01-04", { taken: "2027-01-04", planned: "2027-01-25", rol: "2027-01-05" }],
    ["2027-01-05", { taken: "2027-01-04", planned: "2027-01-26", rol: "2027-01-05" }],
  ])("on %s, with no room before today: the year's first working days", (on, days) => {
    expect(seededDays(on)).toEqual(days);
  });

  it("books three different days of the year, whatever the day", () => {
    for (let on = "2026-01-01"; on < "2029-01-01"; on = addDays(on, 1)) {
      const days = Object.values(seededDays(on));
      expect(new Set(days).size, on).toBe(3);
      expect(
        days.every((day) => day.slice(0, 4) === on.slice(0, 4)),
        on,
      ).toBe(true);
    }
  });
});
