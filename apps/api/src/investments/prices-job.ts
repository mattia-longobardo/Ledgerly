// `instrument-prices` (rewrite plan R5d): the daily closes of the markets whose price is automatic,
// read once for the instance through its prices plugin, then every manual portfolio on a changed
// market rewritten from its oldest changed day. With no prices plugin, the job does nothing.
import { DEFAULT_DAILY_CALLS, refreshPrices } from "@ledgerly/domain/instruments";
import { pricedMarkets, revalueAfterPrices } from "@ledgerly/domain/investments";
import type { Ctx } from "@ledgerly/domain/platform/context";
import { pricesPlugin } from "@ledgerly/domain/platform/plugins";
import { today } from "@ledgerly/domain/shared/dates";
import { forEachUser, instanceDefaults } from "@ledgerly/domain/users";
import { pluginPriceSource } from "@ledgerly/plugin-host";

/**
 * The hours (instance clock, hourly tick at :30) the job reads (PERS-814). 23: after the European and
 * US sessions closed, so the day's close is read the same day, not at the next noon (a session still
 * open is left out). 11: a retry before `investment-plans` at 12:00 prices the instalments.
 */
const PRICE_HOURS: readonly number[] = [11, 23];

/** Whether the hourly tick at `now` is one of {@link PRICE_HOURS} on the clock of `timeZone`. */
export function pricesDue(now: Date, timeZone: string): boolean {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone, hour12: false, hour: "2-digit" })
    .formatToParts(now)
    .find((part) => part.type === "hour")?.value;
  // `hour12: false` renders midnight as "24" in this locale.
  return PRICE_HOURS.includes(Number(hour) % 24);
}

/** The scheduler's question: the instance's zone, Rome's before an admin chose one (as the worker). */
export async function instrumentPricesDue(now: Date = new Date()): Promise<boolean> {
  return pricesDue(now, (await instanceDefaults())?.timeZone ?? "Europe/Rome");
}

/** What the run says in `job_runs.detail`: the shape of a job detail, written here (no import of the jobs). */
type RunDetail = Record<string, string | number | boolean | null>;

export async function refreshInstrumentPrices(now: Date = new Date()): Promise<RunDetail> {
  const plugin = await pricesPlugin();
  if (!plugin) return { plugin: false };
  const people: { ctx: Ctx; markets: Awaited<ReturnType<typeof pricedMarkets>> }[] = [];
  await forEachUser(
    "instrument-prices",
    async (_person, ctx) => {
      people.push({ ctx, markets: await pricedMarkets(ctx) });
    },
    { addon: "investments" },
  );
  const run = await refreshPrices({
    source: pluginPriceSource(plugin.config),
    markets: people.flatMap((person) => person.markets),
    today: today("UTC", now),
    cap: DEFAULT_DAILY_CALLS,
  });
  let portfolios = 0;
  for (const person of people) portfolios += await revalueAfterPrices(person.ctx, run);
  return { plugin: true, read: run.read, changed: run.changed.size, partial: run.partial, portfolios };
}
