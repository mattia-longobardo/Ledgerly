import { describe, expect, it } from "vitest";
import type { CivilDate } from "../../shared/dates";
import type { Cents } from "../../shared/money";
import { type CompetenceLike, type OperationLike, reconcile } from "./pension/reconcile";
import { allPeriod, fundFlows, measurePeriod, type ValuePoint, yearPeriod } from "./period";
import { payslipLines } from "./queries/figures";

// Cometa as of December 2026 (PERS-994), its Q4 2026 seen on the days around its deadline of
// 20 January 2027. The register and the values are the fund's; the Q4 payslips are the ones accrued.
let sequence = 0;
const id = () => `id-${(sequence += 1)}`;

const competence = (month: string | null, cents: Cents): CompetenceLike => ({
  id: id(),
  year: 2026,
  quarter: 4,
  payrollPeriod: month,
  workerCents: cents,
  employerCents: 0n,
  tfrCents: 0n,
  workerEnrollmentCents: null,
  employerEnrollmentCents: null,
});

const operation = (
  on: CivilDate,
  year: number,
  quarter: number,
  cents: Cents,
  classification: OperationLike["classification"] = "contribution",
): OperationLike => ({
  id: id(),
  classification,
  competenceYear: year,
  competenceQuarter: quarter,
  operationDate: on,
  workerCents: cents,
  employerCents: 0n,
  tfrCents: 0n,
  otherCents: 0n,
  feesCents: 0n,
  netCents: cents,
  units: "0",
});

const Q4_PAYSLIPS = [
  competence("2026-10-01", 284_33n),
  competence("2026-11-01", 293_97n),
  // December is not loaded yet: assumed as October, the amount the deadline will find.
  competence("2026-12-01", 284_33n),
  competence(null, 30_66n),
];
const REGISTER = [
  operation("2026-01-20", 2025, 4, 543_44n),
  operation("2026-01-20", 2025, 4, 10_32n, "enrollment"),
  operation("2026-04-13", 2026, 1, 821_41n),
  operation("2026-07-16", 2026, 2, 828_21n),
  operation("2026-11-01", 2026, 3, 841_80n),
];
const Q4_TRANSFER = operation("2027-01-20", 2026, 4, 893_29n);
const NOVEMBER: ValuePoint = { on: "2026-11-30", cents: 3_056_82n };
// The value of late January, with the Q4 in it and the market flat: what the fund shows after the credit.
const JANUARY: ValuePoint = { on: "2027-01-29", cents: 3_950_11n };

function cometa(today: CivilDate, { transfer = false, january = false } = {}) {
  const operations = transfer ? [...REGISTER, Q4_TRANSFER] : REGISTER;
  const quarters = reconcile({
    competences: Q4_PAYSLIPS,
    operations,
    decisions: [],
    period: "quarter",
    calendar: { rule: { day: 20, offsetMonths: 1 }, entries: [] },
    toleranceDays: 15,
    today,
  });
  const q4 = quarters.find((one) => one.year === 2026 && one.quarter === 4)!;
  const months = Q4_PAYSLIPS.map((one) => ({ competence: one, quarter: q4 }));
  const detail = { months, payroll: null, operations } as unknown as Parameters<typeof payslipLines>[0];
  const flows = fundFlows(operations, quarters);
  const points = january ? [NOVEMBER, JANUARY] : [NOVEMBER];
  const all = measurePeriod({ points, flows, period: allPeriod(today) });
  return {
    status: q4.status,
    paidIn: all.paidInCents,
    gain: all.gainCents,
    notInValue: all.notInValueCents,
    payslips2026: payslipLines(detail, yearPeriod(2026, today)).totals,
    payslips2027: payslipLines(detail, yearPeriod(2027, today)).totals,
  };
}

describe("Cometa's Q4 2026 around its deadline (PERS-994)", () => {
  it("before the deadline: accrued, out of every total", () => {
    const before = cometa("2027-01-10");
    expect(before).toMatchObject({
      status: "accrued_not_due",
      paidIn: 3_045_18n,
      gain: 11_64n,
      notInValue: 0n,
    });
    expect(before.payslips2026).toMatchObject({ totalCents: 0n, estimatedCents: 0n, notDueCents: 893_29n });
  });

  it("between the deadline and the tolerance, with a value and no transfer: estimated from 20 January", () => {
    const between = cometa("2027-01-29", { january: true });
    // Without the estimate the value's 893,29 would read as a gain of 904,93.
    expect(between).toMatchObject({ status: "transferred", paidIn: 3_938_47n, gain: 11_64n, notInValue: 0n });
    expect(between.payslips2026).toMatchObject({ totalCents: 0n, notDueCents: 0n });
    expect(between.payslips2027).toMatchObject({
      totalCents: 893_29n,
      estimatedCents: 893_29n,
      contributionsCents: 893_29n,
      otherCents: 0n,
    });
  });

  it("past the tolerance with no transfer: the same estimate", () => {
    const after = cometa("2027-02-10", { january: true });
    expect(after).toMatchObject({ status: "transferred", paidIn: 3_938_47n, gain: 11_64n });
    expect(after.payslips2027).toMatchObject({
      totalCents: 893_29n,
      estimatedCents: 893_29n,
      otherCents: 0n,
    });
  });

  it("with the transfer recorded: the register replaces the estimate, counted once", () => {
    const recorded = cometa("2027-02-10", { transfer: true, january: true });
    expect(recorded).toMatchObject({ status: "reconciled", paidIn: 3_938_47n, gain: 11_64n });
    expect(recorded.payslips2027).toMatchObject({
      totalCents: 893_29n,
      estimatedCents: 0n,
      contributionsCents: 893_29n,
      otherCents: 0n,
    });
  });

  it("with no value since the deadline, the estimate waits for one", () => {
    const waiting = cometa("2027-01-29");
    expect(waiting).toMatchObject({ status: "transferred", paidIn: 3_045_18n, notInValue: 893_29n });
  });
});
