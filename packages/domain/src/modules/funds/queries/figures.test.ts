import { describe, expect, it } from "vitest";
import type { Operation } from "../pension/operations";
import type { FundLine } from "../home";
import {
  gainChart,
  payslipLines,
  recentOperations,
  registerTotals,
  voluntaryCents,
  voluntaryIn,
} from "./figures";

const operation = (overrides: Partial<Operation>): Operation =>
  ({
    id: "op",
    classification: "contribution",
    workerCents: 0n,
    employerCents: 0n,
    tfrCents: 0n,
    otherCents: 0n,
    feesCents: 0n,
    netCents: 0n,
    ...overrides,
  }) as Operation;

describe("the gain chart's figures", () => {
  it("runs the total over the gaps and finds the best and the worst bar", () => {
    const chart = gainChart([100n, null, -50n, 200n], 250n, 0.05);
    expect(chart.cumulative).toEqual([100n, null, 50n, 250n]);
    expect([chart.best, chart.worst]).toEqual([3, 2]);
    expect(chart.scale).toBeCloseTo(0.05 / 250);
  });

  it("has no extremes without a bar, and no scale without a rate or a gain", () => {
    expect(gainChart([null, null], null, null)).toEqual({
      cumulative: [null, null],
      best: null,
      worst: null,
      scale: null,
    });
    expect(gainChart([10n], 0n, 0.01).scale).toBeNull();
    expect(gainChart([10n], 10n, null).scale).toBeNull();
  });
});

describe("the register's figures", () => {
  const rows = [
    operation({ workerCents: 100n, employerCents: 50n, tfrCents: 200n, feesCents: 3n, netCents: 347n }),
    operation({ classification: "voluntary", workerCents: 500n, netCents: 500n }),
    operation({ classification: "withdrawal", otherCents: 300n, netCents: -300n }),
  ];

  it("keeps the voluntary payments out of the payslip's parts, and an exit negative", () => {
    expect(registerTotals(rows)).toEqual({
      workerCents: 100n,
      employerCents: 50n,
      tfrCents: 200n,
      voluntaryCents: 500n,
      otherCents: -300n,
      feesCents: 3n,
      netCents: 547n,
    });
    expect(voluntaryCents(rows)).toBe(500n);
  });

  it("lists the last operations that moved money, newest first", () => {
    const moved = [
      operation({ id: "a", workerCents: 1n }),
      operation({ id: "b" }),
      operation({ id: "c", otherCents: 2n }),
    ];
    expect(recentOperations(moved).map((one) => one.id)).toEqual(["c", "a"]);
    expect(recentOperations(moved, 1).map((one) => one.id)).toEqual(["c"]);
  });
});

describe("the voluntary part of what was paid in (PERS-994)", () => {
  const voluntary = (id: string, operationDate: string) =>
    operation({ id, classification: "voluntary", operationDate, workerCents: 251_00n, netCents: 251_00n });
  const detail = {
    operations: [voluntary("a", "2026-11-17"), voluntary("b", "2026-12-17")],
    movements: [],
  };
  const lineOf = (start: string | null, end: string | null) =>
    ({
      fund: { id: "pac" },
      measure: {
        start: start === null ? null : { on: start, cents: 0n },
        end: end === null ? null : { on: end, cents: 0n },
      },
    }) as unknown as FundLine;
  const detailOf = new Map([["pac", detail]]) as unknown as Parameters<typeof voluntaryIn>[1];

  it("counts only the payments a value of the period has seen", () => {
    expect(voluntaryIn([lineOf("2026-11-01", "2026-12-01")], detailOf)).toBe(251_00n);
    expect(voluntaryIn([lineOf("2026-11-01", "2027-01-01")], detailOf)).toBe(502_00n);
  });

  it("counts none with no value to measure", () => {
    expect(voluntaryIn([lineOf(null, null)], detailOf)).toBe(0n);
  });
});

describe("the payslips' total row (PERS-994)", () => {
  const month = (on: string, cents: bigint, status: string) => ({
    competence: {
      payrollPeriod: on,
      year: 2026,
      quarter: 4,
      workerCents: cents,
      employerCents: 0n,
      tfrCents: 0n,
    },
    quarter: { status },
  });
  it("leaves the payslips accrued and not yet due out of the total, on their own line", () => {
    const detail = {
      payroll: null,
      months: [month("2026-09-01", 280_60n, "reconciled"), month("2026-10-01", 284_33n, "accrued_not_due")],
    } as unknown as Parameters<typeof payslipLines>[0];
    const { lines, totals } = payslipLines(detail, { from: "2026-01-01", to: "2026-12-22" });
    expect(lines).toHaveLength(2);
    expect(totals).toMatchObject({ workerCents: 280_60n, totalCents: 280_60n, notDueCents: 284_33n });
  });
});
