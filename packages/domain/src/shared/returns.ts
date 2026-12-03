// The returns of an amount over time (docs/design/investments.md §2.4, §4.3, D8; audit FND-4): Modified
// Dietz and the money-weighted rate (XIRR) of an account, a fund or a portfolio. Pure, and the one place of the module that works in
// floating point: a rate of return is a ratio, never an amount, and nothing here is written back.
import { addDays, type CivilDate, dayNumber, daysBetween } from "./dates";
import { abs, type Cents } from "./money";

/** A dated amount seen from the person: money put in is negative, money taken out positive. */
interface DatedFlow {
  on: CivilDate;
  cents: Cents;
}

/** The answer: a rate, or why there is none ("not computable" in the UI). */
export type Xirr = { status: "ok"; rate: number } | { status: "none" } | { status: "multiple" };

/** The interval a rate is looked for in (§2.4): −99 % to +1000 % a year. */
const XIRR_MIN = -0.99;
const XIRR_MAX = 10;

/** Points of the scan for sign changes, evenly spaced in log(1 + r). */
const STEPS = 4000;
const TOLERANCE = 1e-10;

/**
 * XIRR (§2.4), the money-weighted rate: shown as the XIRR of a service and of the Investments totals
 * (`/api/v1/investments`, the MCP, the export), of a fund and of a span of a year or more. The annual rate r for which Σ cᵢ / (1 + r)^(tᵢ / 365) = 0, with tᵢ the days from
 * the first flow. The net present value is scanned over [{@link XIRR_MIN}, {@link XIRR_MAX}] for
 * changes of sign: none means no solution, more than one means several (both "not computable");
 * exactly one is narrowed by bisection.
 */
export function xirr(flows: readonly DatedFlow[]): Xirr {
  const present = flows.filter((flow) => flow.cents !== 0n);
  if (!present.some((flow) => flow.cents < 0n) || !present.some((flow) => flow.cents > 0n)) {
    return { status: "none" };
  }
  const first = Math.min(...present.map((flow) => dayNumber(flow.on)));
  const terms = present.map((flow) => ({
    years: (dayNumber(flow.on) - first) / 365,
    amount: Number(flow.cents),
  }));
  // In log(1 + r): the discount factor is exp(−x·t), smooth and finite over the whole interval.
  const npv = (x: number) => terms.reduce((sum, term) => sum + term.amount * Math.exp(-x * term.years), 0);
  const low = Math.log1p(XIRR_MIN);
  const high = Math.log1p(XIRR_MAX);

  const brackets: [number, number][] = [];
  let previousX = low;
  let previous = npv(low);
  if (previous === 0) brackets.push([low, low]);
  for (let step = 1; step <= STEPS; step++) {
    const x = low + ((high - low) * step) / STEPS;
    const value = npv(x);
    if (value === 0) brackets.push([x, x]);
    else if (previous !== 0 && Math.sign(value) !== Math.sign(previous)) brackets.push([previousX, x]);
    previousX = x;
    previous = value;
  }
  if (brackets.length === 0) return { status: "none" };
  if (brackets.length > 1) return { status: "multiple" };

  let [a, b] = brackets[0];
  let fa = npv(a);
  while (b - a > TOLERANCE) {
    const middle = (a + b) / 2;
    const value = npv(middle);
    if (value === 0) {
      a = b = middle;
      break;
    }
    if (Math.sign(value) === Math.sign(fa)) {
      a = middle;
      fa = value;
    } else {
      b = middle;
    }
  }
  return { status: "ok", rate: Math.expm1((a + b) / 2) };
}

/** Below this capital a rate of return says nothing (§4.3). */
export const MIN_CAPITAL_CENTS = 100n;
/** …nor below this share of the gross capital. */
export const MIN_CAPITAL_SHARE = 0.01;

/**
 * The return of a span between two values with the money that moved in it: the return on the money
 * paid in ({@link paidInCapital}, PERS-827), and the money-weighted rate over 365 days or more. `from` is the day of the first value; a flow is money
 * put in (positive) or taken out (negative). The one recipe of Funds' fund and portfolio (FND-4).
 */
export function moneyWeighted(input: {
  from: CivilDate;
  to: CivilDate;
  startCents: Cents;
  endCents: Cents;
  pnlCents: Cents;
  flows: readonly { on: CivilDate; cents: Cents }[];
}): { rate: number | null; xirr: Xirr | null; capital: number | null } {
  const { from, to, startCents, endCents, pnlCents, flows } = input;
  const days = daysBetween(from, to);
  if (days <= 0) return { rate: null, xirr: null, capital: null };
  // The return on the money paid in (PERS-827), as the Investments pages measure it.
  const capital = paidInCapital(startCents, flows).cents;
  const rate = capital < MIN_CAPITAL_CENTS ? null : Number(pnlCents) / Number(capital);
  return {
    rate,
    xirr: spanXirr({ from, to, startCents, endCents, flows }),
    // The capital the rate divides by, so that two rates can be summed (R5b, «Tutti»).
    capital: rate === null ? null : Number(capital),
  };
}

/**
 * The money-weighted rate between two values, `from` the day of the first: only over 365 days or
 * more, since a shorter span would be annualised from too little (§2.4).
 */
function spanXirr(input: {
  from: CivilDate;
  to: CivilDate;
  startCents: Cents;
  endCents: Cents;
  flows: readonly { on: CivilDate; cents: Cents }[];
}): Xirr | null {
  const { from, to, startCents, endCents, flows } = input;
  if (daysBetween(from, to) < 365) return null;
  return xirr([
    { on: from, cents: -startCents },
    ...flows.map((flow) => ({ on: flow.on, cents: -flow.cents })),
    { on: to, cents: endCents },
  ]);
}

/**
 * The simple return: a gain over the capital it was made on, never annualised. Exact to a
 * billionth, from integers: no float on the way in. The return of one stretch between two values,
 * and of a fund's position against what was put in.
 */
export function simpleReturn(gainCents: Cents, capitalCents: Cents): number {
  return Number((gainCents * 1_000_000_000n) / capitalCents) / 1_000_000_000;
}

/**
 * The return on the money paid in: a gain over the opening and the deposits, the withdrawals left out
 * of the base. Not annualised, in floating point. The `simpleReturn` of a service and of the
 * Investments totals, which `/api/v1/investments`, the MCP and the export publish (D9). `null` when
 * nothing was paid in.
 */
export function returnOnPaidIn(gainCents: Cents, paidInCents: Cents): number | null {
  return paidInCents <= 0n ? null : Number(gainCents) / Number(paidInCents);
}

/**
 * The return on the net capital: a P&L over the opening and the deposits less the withdrawals. The
 * rate of a manual service since it started (PERS-335, `manualPnl.rate`). `null` when the net capital
 * is not above zero.
 */
export function returnOnNetCapital(pnlCents: Cents, netCents: Cents): number | null {
  return netCents <= 0n ? null : Number(pnlCents) / Number(netCents);
}

/** The return of a period on the Investments pages, the hero, a service's row and its Overview. */
export interface PeriodReturn {
  /**
   * The period's return on the money paid in (PERS-827): the P&L over the value at the start plus the
   * money put in less the money taken out in the period — the «net invested» the pages show. When
   * more went out than in (a broker's profit taken out), over the gross money put in instead
   * (`method: "invested"`). `null` below {@link MIN_CAPITAL_CENTS}. The wire still calls it
   * `modifiedDietz` and the net base `method: "dietz"`, so that no reader of the API breaks.
   */
  dietz: number | null;
  method: "dietz" | "invested";
  /** The capital the rate divides by, in cents: so that the rates of more services can be summed. */
  capitalCents: number;
  /** XIRR over the period, only when it covers at least a year (§4.3). */
  xirr: Xirr | null;
  /** Σ |flows| is more than the capital at the start. */
  largeFlows: boolean;
}

/**
 * The capital a return of a period divides by (PERS-827): the start plus the net money put in, or
 * the gross money put in when that is not above {@link MIN_CAPITAL_CENTS}. A flow is money put in
 * (positive) or taken out (negative).
 */
function paidInCapital(
  startCents: Cents,
  flows: readonly { cents: Cents }[],
): { cents: Cents; method: PeriodReturn["method"] } {
  const net = flows.reduce((sum, flow) => sum + flow.cents, startCents);
  if (net >= MIN_CAPITAL_CENTS) return { cents: net, method: "dietz" };
  const gross = flows.reduce((sum, flow) => (flow.cents > 0n ? sum + flow.cents : sum), 0n);
  return { cents: (startCents > 0n ? startCents : 0n) + gross, method: "invested" };
}

/**
 * The return of a period of a service on the Investments pages (PERS-827): the P&L over
 * {@link paidInCapital}, and the XIRR of a span of a year or more. A flow is money put in (positive)
 * or taken out (negative).
 */
export function periodReturn(input: {
  from: CivilDate;
  to: CivilDate;
  startCents: Cents;
  endCents: Cents;
  pnlCents: Cents;
  flows: readonly { on: CivilDate; cents: Cents }[];
}): PeriodReturn {
  const { from, to, startCents, endCents, pnlCents, flows } = input;
  const capital = paidInCapital(startCents, flows);
  const moved = flows.reduce((sum, flow) => sum + abs(flow.cents), 0n);
  return {
    dietz: capital.cents < MIN_CAPITAL_CENTS ? null : Number(pnlCents) / Number(capital.cents),
    method: capital.method,
    capitalCents: Number(capital.cents),
    xirr: spanXirr({ from: addDays(from, -1), to, startCents, endCents, flows }),
    largeFlows: moved > abs(startCents),
  };
}
