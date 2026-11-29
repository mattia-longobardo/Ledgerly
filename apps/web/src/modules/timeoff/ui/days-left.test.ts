import { describe, expect, it } from "vitest";
import { daysLeft, shareOf, type View } from "./words";

/** A balance as `daysLeft` reads it: the residual of the year and where the forecast opens. */
function balance(
  typeId: string,
  remainingMinutes: number | null,
  opening: { source: "payslip" | "year"; minutes: number; accruedThrough: string },
) {
  return { typeId, residual: { remainingMinutes }, forecastInput: { opening } };
}
const view = (...balances: ReturnType<typeof balance>[]) => ({ balances }) as unknown as View;

describe("daysLeft (PERS-753)", () => {
  it("is the last payslip's RES., through the month of use it counts", () => {
    // The October payslip counts the use through September; a later year reads it all the same.
    const left = daysLeft(
      view(
        balance("vacation", 4400, { source: "payslip", minutes: 4400, accruedThrough: "2026-10-01" }),
        balance("rol", null, { source: "payslip", minutes: 1720, accruedThrough: "2026-10-01" }),
      ),
    );
    expect(left).toEqual({
      through: "2026-09-01",
      rows: [
        { typeId: "vacation", minutes: 4400 },
        { typeId: "rol", minutes: 1720 },
      ],
    });
  });

  it("keeps the residual of the year for a type no payslip prints, and names no month", () => {
    const left = daysLeft(
      view(balance("vacation", 960, { source: "year", minutes: 0, accruedThrough: "2025-12-01" })),
    );
    expect(left).toEqual({ through: null, rows: [{ typeId: "vacation", minutes: 960 }] });
  });

  it("goes back across the year for a January payslip", () => {
    const left = daysLeft(
      view(balance("vacation", 0, { source: "payslip", minutes: 0, accruedThrough: "2027-01-01" })),
    );
    expect(left.through).toBe("2026-12-01");
  });
});

describe("shareOf", () => {
  it("measures against the allowance, or against the total without one", () => {
    expect(shareOf(10, 40, 20)).toBe(0.25);
    expect(shareOf(10, null, 20)).toBe(0.5);
    expect(shareOf(0, null, 0)).toBe(0);
  });
});
