import { describe, expect, it } from "vitest";
import type { MonthKey } from "../../../shared/dates";
import {
  bridge,
  currentCompartment,
  heldAt,
  type MovementLike,
  paidInAt,
  pensionMetrics,
  sumUnits,
  valuePoints,
} from "./metrics";
import { type OperationLike, reconcile } from "./reconcile";
import { DEFAULT_TOLERANCE_DAYS, netOfFees } from "./rules";

/** Due on the 20th of the month after each quarter: 20 April, 20 July, 20 October, 20 January. */
const QUARTERLY_CALENDAR = { rule: { day: 20, offsetMonths: 1 }, entries: [] };
/** 5,16 € + 5,16 € once, 12 € a year taken 3 € a quarter. */
const QUARTERLY_FEES = { enrollmentCents: 1032n, quarterCents: 300n };

/** A twin fund: invented amounts that add up like the real ones. */

const operation = (overrides: Partial<OperationLike>): OperationLike => ({
  id: `op-${overrides.operationDate}-${overrides.classification ?? "contribution"}`,
  classification: "contribution",
  competenceYear: null,
  competenceQuarter: null,
  operationDate: "2031-04-18",
  workerCents: 0n,
  employerCents: 0n,
  tfrCents: 0n,
  otherCents: 0n,
  feesCents: 0n,
  netCents: 0n,
  units: "0",
  ...overrides,
});

const FIRST = operation({
  competenceYear: 2031,
  competenceQuarter: 1,
  workerCents: 7_500n,
  employerCents: 13_500n,
  tfrCents: 45_000n,
  feesCents: 300n,
  netCents: 65_700n,
  units: "30.000",
});
const ENROLLMENT = operation({
  classification: "enrollment",
  competenceYear: 2031,
  competenceQuarter: 1,
  workerCents: 516n,
  employerCents: 516n,
  feesCents: 1_032n,
  netCents: 0n,
});
const SECOND = operation({
  operationDate: "2031-07-18",
  competenceYear: 2031,
  competenceQuarter: 2,
  workerCents: 2_500n,
  employerCents: 4_500n,
  tfrCents: 15_000n,
  feesCents: 300n,
  netCents: 21_700n,
  units: "10.000",
});

const MOVEMENTS: MovementLike[] = [
  {
    operationId: FIRST.id,
    compartment: "CRESCITA",
    units: "30.000",
    unitPrice: "21.900",
    unitPriceDate: "2031-04-30",
  },
  {
    operationId: ENROLLMENT.id,
    compartment: "CRESCITA",
    units: "0.000",
    unitPrice: "21.900",
    unitPriceDate: "2031-04-30",
  },
  {
    operationId: SECOND.id,
    compartment: "CRESCITA",
    units: "5.000",
    unitPrice: "21.700",
    unitPriceDate: "2031-07-31",
  },
  {
    operationId: SECOND.id,
    compartment: "SICUREZZA",
    units: "5.000",
    unitPrice: "21.700",
    unitPriceDate: "2031-07-31",
  },
];

const COMPETENCES = [
  ...["2031-01-01", "2031-02-01", "2031-03-01"].map((month, index) => ({
    id: month,
    year: 2031,
    quarter: 1,
    payrollPeriod: month,
    workerCents: 2_500n,
    employerCents: 4_500n,
    tfrCents: 15_000n,
    workerEnrollmentCents: index === 0 ? 516n : null,
    employerEnrollmentCents: index === 0 ? 516n : null,
  })),
  {
    id: "2031-04-01",
    year: 2031,
    quarter: 2,
    payrollPeriod: "2031-04-01",
    workerCents: 2_500n,
    employerCents: 4_500n,
    tfrCents: 15_000n,
    workerEnrollmentCents: null,
    employerEnrollmentCents: null,
  },
  {
    id: "thirteenth",
    year: 2031,
    quarter: 4,
    payrollPeriod: null,
    workerCents: 500n,
    employerCents: null,
    tfrCents: null,
    workerEnrollmentCents: null,
    employerEnrollmentCents: null,
  },
];

function metricsOf(
  operations = [FIRST, ENROLLMENT, SECOND],
  value = { cents: 95_000n, on: "2031-08-31", source: "statement" as const },
) {
  const quarters = reconcile({
    competences: COMPETENCES,
    operations,
    decisions: [],
    period: "quarter",
    calendar: QUARTERLY_CALENDAR,
    toleranceDays: DEFAULT_TOLERANCE_DAYS,
    today: "2031-09-19",
  });
  return pensionMetrics({ value, operations, movements: MOVEMENTS, quarters });
}

/** The owner's own case: no document of the fund's, a value recorded by hand, quarters past due. */
function payslipsOnly(value: { cents: bigint; on: string; source: "statement" | "manual" }) {
  const quarters = reconcile({
    competences: COMPETENCES,
    operations: [],
    decisions: [],
    period: "quarter",
    calendar: QUARTERLY_CALENDAR,
    toleranceDays: DEFAULT_TOLERANCE_DAYS,
    today: "2032-03-31",
  });
  return pensionMetrics({ value, operations: [], movements: [], quarters, fees: QUARTERLY_FEES });
}

describe("the six quantities (GC §1, §9, §12)", () => {
  it("keeps accrued, paid in, invested, value, gain and still-to-credit apart", () => {
    const metrics = metricsOf();
    expect(metrics.accruedCents).toBe(88_500n);
    expect(metrics.paidInCents).toBe(89_032n);
    expect(metrics.enrollmentCents).toBe(1_032n);
    expect(metrics.feesCents).toBe(1_632n);
    expect(metrics.investedCents).toBe(87_400n);
    expect(metrics.value).toMatchObject({ cents: 95_000n, on: "2031-08-31" });
    expect(metrics.gainCents).toBe(5_968n);
    expect(metrics.gainFraction).toBeCloseTo(0.067, 3);
    expect(metrics.pendingCents).toBe(500n);
    expect(metrics.pending).toEqual([{ year: 2031, quarter: 4, due: "2032-01-20", cents: 500n }]);
    expect(metrics.coveredUntil).toBe("2031-06-01");
    expect(metrics.units).toBe("40.000");
    expect(metrics.lastPrice).toEqual({ price: "21.700", on: "2031-07-31" });
  });

  it("reconciles the numbers that differ, to the cent (GC §12)", () => {
    const lines = bridge(metricsOf())!;
    expect(lines.map((line) => [line.key, line.cents])).toEqual([
      ["accrued", 88_500n],
      ["pending", -500n],
      ["enrollment", 1_032n],
      ["paidIn", 89_032n],
      ["fees", -1_632n],
      ["invested", 87_400n],
      ["market", 7_600n],
      ["value", 95_000n],
    ]);
  });

  it("says why a figure cannot be computed instead of showing a number", () => {
    const metrics = metricsOf([FIRST, ENROLLMENT, SECOND], null as never);
    expect(metrics.gainCents).toBeNull();
    expect(metrics.gainReason).toBe("no_value");
    expect(metrics.gainFraction).toBeNull();
    expect(bridge(metrics)).toBeNull();
    const nothing = pensionMetrics({
      value: { cents: 0n, on: "2031-08-31", source: "manual" },
      operations: [],
      movements: [],
      quarters: [],
    });
    expect(nothing.gainReason).toBe("nothing_paid");
    expect(nothing.gainFraction).toBeNull();
  });

  it("does not count a credit later than the value as a loss (GC §13)", () => {
    const late = operation({
      operationDate: "2031-09-15",
      competenceYear: 2031,
      competenceQuarter: 3,
      workerCents: 5_000n,
      netCents: 5_000n,
    });
    const metrics = metricsOf([FIRST, ENROLLMENT, SECOND, late]);
    expect(metrics.paidInCents).toBe(89_032n);
    expect(metrics.laterCents).toBe(5_000n);
    expect(metrics.gainCents).toBe(5_968n);
  });

  it("treats a transfer in as capital, never as a gain, and a withdrawal as capital out (GC §13)", () => {
    const transfer = operation({
      operationDate: "2031-08-20",
      classification: "transfer_in",
      otherCents: 100_000n,
      netCents: 99_000n,
      feesCents: 1_000n,
    });
    const withdrawal = operation({
      operationDate: "2031-08-22",
      classification: "withdrawal",
      otherCents: -20_000n,
      netCents: -21_000n,
      feesCents: 1_000n,
    });
    const metrics = metricsOf([FIRST, ENROLLMENT, SECOND, transfer, withdrawal], {
      cents: 175_000n,
      on: "2031-08-31",
      source: "statement",
    });
    expect(metrics.transfersInCents).toBe(100_000n);
    expect(metrics.withdrawalsCents).toBe(20_000n);
    // 1750.00 − 890.32 − 1000.00 + 200.00 = 59.68: the transfer added no gain at all.
    expect(metrics.gainCents).toBe(5_968n);
  });

  it("adds units up without inventing precision (GC §13)", () => {
    expect(sumUnits(["20.802", "30.926", "30.427"])).toBe("82.155");
    expect(sumUnits(["1.5", "2.25"])).toBe("3.750");
    expect(sumUnits(["30.000000", "10.000000"])).toBe("40.000");
    expect(sumUnits([])).toBeNull();
  });

  it("draws only documented points, held between them (GC §5)", () => {
    const points = valuePoints([{ on: "2031-08-31", cents: 95_000n }], MOVEMENTS);
    expect(points).toEqual([
      { on: "2031-04-30", cents: 65_700n, kind: "units" },
      { on: "2031-07-31", cents: 86_800n, kind: "units" },
      { on: "2031-08-31", cents: 95_000n, kind: "statement" },
    ]);
    const months = ["2031-03-01", "2031-04-01", "2031-05-01", "2031-06-01", "2031-07-01", "2031-08-01"];
    expect(heldAt(points, months)).toEqual([null, 65_700n, 65_700n, 65_700n, 86_800n, 95_000n]);
    expect(paidInAt([FIRST, ENROLLMENT, SECOND], months)).toEqual([
      0n,
      67_032n,
      67_032n,
      67_032n,
      89_032n,
      89_032n,
    ]);
  });

  /*
    A fund fed by the payslips alone: no operation of the fund's ever imported, a value written by
    hand. The gain is what the value exceeds the money the transfer schedule has already carried —
    measuring it against a zero made the whole position read as gain (owner, 2026-09-20).
  */
  describe("a fund with no document of its own", () => {
    it("measures the gain against what the schedule has carried by the value's date", () => {
      const metrics = payslipsOnly({ cents: 100_000n, on: "2032-01-31", source: "manual" });
      // Only I 2031 is a whole quarter here: II and IV are missing payslips of their own, so they
      // are incomplete data and nothing says they were carried. 660.00 with its 10.32 of enrolment
      // quotas, gross: the fees are inside what was paid, as the provider's own site counts it.
      expect(metrics.transferredCents).toBe(67_032n);
      expect(metrics.standsOnPayslips).toBe(true);
      expect(metrics.paidInCents).toBe(0n);
      expect(metrics.gainBasisCents).toBe(67_032n);
      expect(metrics.gainCents).toBe(32_968n);
      expect(metrics.gainFraction).toBeCloseTo(32_968 / 67_032, 6);
    });

    it("estimates the fees from Settings and closes the bridge with them", () => {
      const metrics = payslipsOnly({ cents: 100_000n, on: "2032-01-31", source: "manual" });
      expect(metrics.enrollmentCents).toBe(1_032n);
      expect(metrics.feesEnrollmentCents).toBe(1_032n);
      expect(metrics.feesAssociationCents).toBe(300n);
      expect(metrics.feesCents).toBe(1_332n);
      const lines = bridge(metrics)!;
      expect(lines.find((line) => line.key === "other")).toBeUndefined();
      expect(lines.find((line) => line.key === "paidIn")?.cents).toBe(67_032n);
      expect(lines.find((line) => line.key === "invested")?.cents).toBe(65_700n);
    });

    it("draws the paid-in line stepping at each deadline, not flat at zero", () => {
      const quarters = reconcile({
        competences: COMPETENCES,
        operations: [],
        decisions: [],
        period: "quarter",
        calendar: QUARTERLY_CALENDAR,
        toleranceDays: DEFAULT_TOLERANCE_DAYS,
        today: "2032-03-31",
      });
      const months: MonthKey[] = ["2031-03-01", "2031-04-01", "2031-05-01"];
      // I 2031 lands on 20 Apr 2031: nothing in March, 670.32 with its enrolment from April on.
      expect(paidInAt([], months, quarters)).toEqual([0n, 67_032n, 67_032n]);
      // A quarter with an operation is that operation: `FIRST` is worth 660.00, and only the
      // enrolment quotas no operation covers stand in beside it, never the 660.00 a second time.
      const withFirst = reconcile({
        competences: COMPETENCES,
        operations: [FIRST],
        decisions: [],
        period: "quarter",
        calendar: QUARTERLY_CALENDAR,
        toleranceDays: DEFAULT_TOLERANCE_DAYS,
        today: "2032-03-31",
      });
      expect(paidInAt([FIRST], months, withFirst)).toEqual([0n, 67_032n, 67_032n]);
    });

    it("leaves a quarter carried after the value's date out of the gain", () => {
      // I 2031 falls due on 20 Apr 2031: a value dated the day before cannot contain it, so
      // nothing is known to be inside that value and it is a position, not a gain.
      const metrics = payslipsOnly({ cents: 100_000n, on: "2031-04-19", source: "manual" });
      expect(metrics.transferredCents).toBe(67_032n);
      expect(metrics.gainBasisCents).toBe(0n);
      expect(metrics.gainCents).toBeNull();
      expect(metrics.gainReason).toBe("nothing_paid");
    });

    it("calls the value a position and not a gain when nothing is known to have gone in", () => {
      const quarters = reconcile({
        competences: [],
        operations: [],
        decisions: [],
        period: "quarter",
        calendar: QUARTERLY_CALENDAR,
        toleranceDays: DEFAULT_TOLERANCE_DAYS,
        today: "2032-03-31",
      });
      const metrics = pensionMetrics({
        value: { cents: 225_105n, on: "2026-09-01", source: "manual" },
        operations: [],
        movements: [],
        quarters,
      });
      expect(metrics.gainBasisCents).toBe(0n);
      expect(metrics.gainCents).toBeNull();
      expect(metrics.gainReason).toBe("nothing_paid");
    });
  });
});

describe("fees off a transfer (GC §6.1)", () => {
  it("takes the quarterly fee off a contribution and the enrolment fee off the enrolment only", () => {
    expect(netOfFees(66_000n, 1_032n, QUARTERLY_FEES)).toEqual({
      grossCents: 67_032n,
      feesCents: 1_332n,
      netCents: 65_700n,
    });
    expect(netOfFees(66_000n, 0n, QUARTERLY_FEES).netCents).toBe(65_700n);
    // Never more enrolment fee than the enrolment quotas themselves.
    expect(netOfFees(0n, 500n, QUARTERLY_FEES)).toEqual({ grossCents: 500n, feesCents: 500n, netCents: 0n });
  });
});

describe("the compartment and the units points (funds-ux §4, §5.2)", () => {
  const movement = (compartment: string, units: string, on: string, price = "10") => ({
    operationId: `op-${on}`,
    compartment,
    units,
    unitPrice: price,
    unitPriceDate: on,
  });

  it("reads the compartment from the movements, the largest one still held", () => {
    expect(currentCompartment([movement("CRESCITA", "5", "2031-04-30")], null)).toBe("CRESCITA");
    expect(
      currentCompartment(
        [
          movement("CRESCITA", "5", "2031-04-30"),
          movement("CRESCITA", "-5", "2031-05-30"),
          movement("REDDITO", "6", "2031-05-30"),
        ],
        "Crescita",
      ),
    ).toBe("REDDITO");
    expect(
      currentCompartment([
        movement("SICUREZZA", "5", "2031-04-30"),
        movement("CRESCITA", "35", "2031-04-30"),
      ]),
    ).toBe("CRESCITA");
    expect(currentCompartment([], "Crescita")).toBe("Crescita");
    expect(currentCompartment([], null)).toBeNull();
  });

  it("drops a units point less than 3 days from a documented value, and keeps one 3 days away", () => {
    const points = valuePoints(
      [{ on: "2031-05-01", cents: 100n }],
      [movement("CRESCITA", "5", "2031-04-28"), movement("CRESCITA", "5", "2031-04-30")],
    );
    expect(points.map((point) => [point.on, point.kind])).toEqual([
      ["2031-04-28", "units"],
      ["2031-05-01", "statement"],
    ]);
  });
});

/*
  The owner's Cometa position at 30/11/2026, from the fund's own statement: three quarters entered
  as operations, the third quarter of 2026 not yet, its payslips past their deadline. The value
  holds that quarter, so the gain has to count it as paid in: +11,64 € as the statement says, not
  the +853,44 € of the operations alone (owner, 2026-12-12).
*/
describe("a quarter the schedule carried beside the fund's own operations", () => {
  const month = (payrollPeriod: string, worker: bigint, employer: bigint, tfr: bigint) => ({
    id: payrollPeriod,
    year: Number(payrollPeriod.slice(0, 4)),
    quarter: Math.floor((Number(payrollPeriod.slice(5, 7)) - 1) / 3) + 1,
    payrollPeriod,
    workerCents: worker,
    employerCents: employer,
    tfrCents: tfr,
    workerEnrollmentCents: payrollPeriod === "2025-11-01" ? 516n : null,
    employerEnrollmentCents: payrollPeriod === "2025-11-01" ? 516n : null,
  });
  const competences = [
    month("2025-11-01", 707n, 0n, 20_119n),
    month("2025-12-01", 2_826n, 6_476n, 24_216n),
    month("2026-01-01", 2_826n, 5_181n, 19_373n),
    month("2026-02-01", 2_826n, 5_181n, 19_374n),
    month("2026-03-01", 2_826n, 5_181n, 19_373n),
    month("2026-04-01", 2_826n, 5_181n, 19_373n),
    month("2026-05-01", 2_826n, 5_181n, 19_373n),
    month("2026-06-01", 3_066n, 5_621n, 19_374n),
    month("2026-07-01", 3_066n, 5_621n, 19_373n),
    month("2026-08-01", 3_066n, 5_621n, 19_373n),
    month("2026-09-01", 3_066n, 5_621n, 19_373n),
    month("2026-10-01", 3_066n, 5_621n, 19_746n),
    month("2026-11-01", 3_066n, 5_621n, 20_710n),
  ];
  const operations = [
    operation({
      operationDate: "2026-01-20",
      competenceYear: 2025,
      competenceQuarter: 4,
      workerCents: 3_533n,
      employerCents: 6_476n,
      tfrCents: 44_335n,
      feesCents: 300n,
      netCents: 54_044n,
    }),
    operation({
      classification: "enrollment",
      operationDate: "2026-01-20",
      competenceYear: 2025,
      competenceQuarter: 4,
      otherCents: 1_032n,
      feesCents: 1_032n,
    }),
    operation({
      operationDate: "2026-04-13",
      competenceYear: 2026,
      competenceQuarter: 1,
      workerCents: 8_478n,
      employerCents: 15_543n,
      tfrCents: 58_120n,
      feesCents: 300n,
      netCents: 81_841n,
    }),
    operation({
      operationDate: "2026-07-16",
      competenceYear: 2026,
      competenceQuarter: 2,
      workerCents: 8_718n,
      employerCents: 15_983n,
      tfrCents: 58_120n,
      feesCents: 300n,
      netCents: 82_521n,
    }),
  ];
  const quarters = reconcile({
    competences,
    operations,
    decisions: [],
    period: "quarter",
    calendar: QUARTERLY_CALENDAR,
    toleranceDays: DEFAULT_TOLERANCE_DAYS,
    today: "2026-12-12",
  });
  const metrics = pensionMetrics({
    value: { cents: 305_682n, on: "2026-11-30", source: "manual" },
    operations,
    movements: [],
    quarters,
    fees: QUARTERLY_FEES,
  });

  it("measures the gain against the operations and the quarter they do not cover yet", () => {
    expect(metrics.paidInCents).toBe(220_338n);
    expect(metrics.transferredCents).toBe(84_180n);
    // Totale entrate of the statement: 3 045,18 €; Rendimento: 11,64 €.
    expect(metrics.gainBasisCents).toBe(304_518n);
    expect(metrics.gainCents).toBe(1_164n);
  });

  it("closes the bridge on the statement's net with no unexplained line", () => {
    // Quota spese of the statement: 4 × 3,00 € + 10,32 € of enrolment.
    expect(metrics.feesEnrollmentCents + metrics.feesAssociationCents).toBe(2_232n);
    const lines = bridge(metrics)!;
    expect(lines.find((line) => line.key === "other")).toBeUndefined();
    // The statement's Importo netto spese summed: 3 022,86 €.
    expect(lines.find((line) => line.key === "invested")?.cents).toBe(302_286n);
  });

  it("does not stand in for an enrolment written with no period, which no quarter can claim", () => {
    const unlinked = operations.map((one) =>
      one.classification === "enrollment" ? { ...one, competenceYear: null, competenceQuarter: null } : one,
    );
    const again = reconcile({
      competences,
      operations: unlinked,
      decisions: [],
      period: "quarter",
      calendar: QUARTERLY_CALENDAR,
      toleranceDays: DEFAULT_TOLERANCE_DAYS,
      today: "2026-12-12",
    });
    const value = { cents: 305_682n, on: "2026-11-30", source: "manual" as const };
    const figures = pensionMetrics({
      value,
      operations: unlinked,
      movements: [],
      quarters: again,
      fees: QUARTERLY_FEES,
    });
    expect(figures.gainBasisCents).toBe(304_518n);
    expect(figures.enrollmentCents).toBe(1_032n);
  });

  it("draws the quarter into the paid-in line at its deadline", () => {
    expect(paidInAt(operations, ["2026-09-01", "2026-10-01"], quarters)).toEqual([220_338n, 304_518n]);
  });
});
