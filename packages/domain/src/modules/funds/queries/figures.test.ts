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

describe("the payslips against the register (PERS-994)", () => {
  // Cometa as of 2026-12: Q4 2025 paid on 20 Jan 2026 with the enrolment quota, Q1 2026 paid, Q4 2026 accrued.
  const month = (
    on: string | null,
    year: number,
    quarter: number,
    cents: bigint,
    status: string,
    paidOn?: string,
  ) => ({
    competence: { payrollPeriod: on, year, quarter, workerCents: cents, employerCents: 0n, tfrCents: 0n },
    quarter: { status, operationDates: paidOn === undefined ? [] : [paidOn] },
  });
  const detail = {
    payroll: null,
    months: [
      month("2025-11-01", 2025, 4, 211_51n, "reconciled", "2026-01-20"),
      month("2025-12-01", 2025, 4, 331_93n, "reconciled", "2026-01-20"),
      month("2026-01-01", 2026, 1, 273_80n, "reconciled", "2026-04-13"),
      month("2026-02-01", 2026, 1, 273_81n, "reconciled", "2026-04-13"),
      month("2026-03-01", 2026, 1, 273_80n, "reconciled", "2026-04-13"),
      month("2026-10-01", 2026, 4, 284_33n, "accrued_not_due"),
      month(null, 2026, 4, 30_66n, "accrued_not_due"),
    ],
    operations: [
      operation({ id: "q4", operationDate: "2026-01-20", workerCents: 543_44n }),
      operation({
        id: "enr",
        classification: "enrollment",
        operationDate: "2026-01-20",
        workerCents: 10_32n,
      }),
      operation({ id: "q1", operationDate: "2026-04-13", workerCents: 821_41n }),
    ],
  } as unknown as Parameters<typeof payslipLines>[0];
  const periods = {
    "2025": { from: "2025-01-01", to: "2025-12-31" },
    "2026": { from: "2026-01-01", to: "2026-12-22" },
    all: { from: null, to: "2026-12-22" },
    "Q1 2026": { from: "2026-01-01", to: "2026-03-31" },
  };

  it.each(Object.entries(periods))(
    "adds the payslips paid in up to the register's total in %s",
    (_name, period) => {
      const { totals } = payslipLines(detail, period);
      expect(totals.totalCents + totals.enrollmentCents + totals.otherCents).toBe(totals.contributionsCents);
      expect(totals.otherCents).toBe(0n);
    },
  );

  it("counts a payslip on the day of the transfer that covers it, and leaves what is not due out", () => {
    const year = payslipLines(detail, periods["2026"]);
    expect(year.lines).toHaveLength(7);
    expect(year.totals).toMatchObject({
      totalCents: 1_364_85n,
      enrollmentCents: 10_32n,
      contributionsCents: 1_375_17n,
      notDueCents: 314_99n,
    });
    expect(payslipLines(detail, periods["2025"]).lines).toHaveLength(0);
  });

  it("names what no payslip explains", () => {
    const extra = {
      ...detail,
      operations: [
        ...(detail.operations as unknown[]),
        operation({ id: "v", classification: "voluntary", operationDate: "2026-05-05", workerCents: 50_00n }),
      ],
    } as unknown as Parameters<typeof payslipLines>[0];
    expect(payslipLines(extra, periods["2026"]).totals.otherCents).toBe(50_00n);
  });
});

describe("the estimate of a quarter paid with no transfer recorded (PERS-994)", () => {
  const component = (name: string, cents: bigint) => ({
    component: name,
    accruedCents: cents,
    status: "transferred",
  });
  const quarter = {
    year: 2026,
    quarter: 4,
    status: "transferred",
    due: "2027-01-20",
    operationDates: [],
    components: [component("worker", 600_00n), component("enrollment", 10_00n)],
  };
  const detailOf = (operations: unknown[]) =>
    ({
      payroll: null,
      months: [
        {
          competence: {
            payrollPeriod: "2026-11-01",
            year: 2026,
            quarter: 4,
            workerCents: 600_00n,
            employerCents: 0n,
            tfrCents: 0n,
          },
          quarter,
        },
      ],
      operations,
    }) as unknown as Parameters<typeof payslipLines>[0];
  const year = { from: "2027-01-01", to: "2027-02-10" };

  it("is the flows' estimate, the enrolment quota included, on the deadline", () => {
    expect(payslipLines(detailOf([]), year).totals).toMatchObject({
      totalCents: 600_00n,
      enrollmentCents: 10_00n,
      estimatedCents: 610_00n,
      contributionsCents: 610_00n,
      otherCents: 0n,
    });
  });

  it("counts nothing twice beside a contribution written with no period", () => {
    const unlinked = operation({
      id: "x",
      operationDate: "2027-01-22",
      workerCents: 600_00n,
      competenceYear: null,
      competenceQuarter: null,
    });
    expect(payslipLines(detailOf([unlinked]), year).totals).toMatchObject({
      estimatedCents: 10_00n,
      contributionsCents: 610_00n,
      otherCents: 0n,
    });
  });
});
