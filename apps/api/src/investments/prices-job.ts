// `instrument-prices` (rewrite plan R5d): the daily closes of the markets whose price is automatic,
// read once for the instance through its prices plugin, then every manual portfolio on a changed
// market rewritten from its oldest changed day. With no prices plugin, the job does nothing.
import { DEFAULT_DAILY_CALLS, refreshPrices } from "@ledgerly/domain/instruments";
import { pricedMarkets, revalueAfterPrices } from "@ledgerly/domain/investments";
import { type Ctx, requireAdminCtx } from "@ledgerly/domain/platform/context";
import {
  nextSyncAt,
  nextSyncTimes,
  previewSchedule,
  type SyncSchedule,
  syncScheduleSchema,
} from "@ledgerly/domain/platform/integrations";
import { pricesPlugin } from "@ledgerly/domain/platform/plugins";
import { readSetting, writeSetting } from "@ledgerly/domain/platform/settings";
import { today } from "@ledgerly/domain/shared/dates";
import { forEachUser, instanceDefaults } from "@ledgerly/domain/users";
import { pluginPriceSource } from "@ledgerly/plugin-host";

/**
 * When the job reads (PERS-822): rules of the scheduler (docs/scheduler.md) on the instance's clock,
 * saved by an admin under {@link PRICES_SCHEDULE_KEY}. The default is PERS-814's: 23:30, after the
 * European and US sessions closed, so the day's close is read the same day; 11:30, a retry before
 * `investment-plans` at 12:00 prices the instalments.
 */
const PRICES_SCHEDULE_KEY = "jobs.instrument_prices.schedule";
export const DEFAULT_PRICES_SCHEDULE: SyncSchedule = {
  rules: [{ kind: "times", times: ["11:30", "23:30"], days: { kind: "every" } }],
};

/** How late a minute tick may still start a slot: a tick waits in the queue behind a long sync. */
const LATE_MS = 15 * 60_000;

/** The schedule saved by an admin, or the default when none (or an unreadable one) is saved. */
async function pricesSchedule(): Promise<SyncSchedule> {
  const parsed = syncScheduleSchema.safeParse((await readSetting(PRICES_SCHEDULE_KEY))?.value);
  return parsed.success ? parsed.data : DEFAULT_PRICES_SCHEDULE;
}

/** The zone of the schedule: the instance's, Rome's before an admin chose one (as the worker). */
export async function pricesTimeZone(): Promise<string> {
  return (await instanceDefaults())?.timeZone ?? "Europe/Rome";
}

/**
 * Whether a minute tick at `now` starts the job: a slot of `schedule` fell in the last
 * {@link LATE_MS} and no scheduled run started since. After a stop of the worker, no catch-up of
 * older slots (as cron). The minimum gap of 15 minutes keeps at most one slot in the window.
 */
export function pricesDue(
  schedule: SyncSchedule,
  timeZone: string,
  now: Date,
  lastStart: Date | null,
): boolean {
  const slot = nextSyncTimes(schedule, timeZone, new Date(now.getTime() - LATE_MS), 2)
    .filter((slotAt) => slotAt <= now)
    .at(-1);
  return slot !== undefined && (lastStart === null || lastStart < slot);
}

/**
 * The scheduler's question, every minute: the saved rules against the last scheduled start, which
 * the worker reads (`lastStart`) only when a slot is in the window.
 */
export async function instrumentPricesDue(
  lastStart: () => Promise<Date | null>,
  now: Date = new Date(),
): Promise<boolean> {
  const [schedule, timeZone] = await Promise.all([pricesSchedule(), pricesTimeZone()]);
  const due = (last: Date | null) => pricesDue(schedule, timeZone, now, last);
  return due(null) && due(await lastStart());
}

/** The schedule as the admin's card shows it, with its next run on the instance's clock. */
export async function pricesScheduleView(now: Date = new Date()) {
  const [schedule, timeZone] = await Promise.all([pricesSchedule(), pricesTimeZone()]);
  return { schedule, timeZone, next: nextSyncAt(schedule, timeZone, now) };
}

/** Saves the rules (admin only), refused with the preview's problems when there are any. */
export async function savePricesSchedule(
  ctx: Pick<Ctx, "role" | "userId">,
  rules: readonly unknown[],
): Promise<{ ok: true } | { ok: false; problems: ReturnType<typeof previewSchedule>["problems"] }> {
  requireAdminCtx(ctx, () => new Error("forbidden"));
  const { problems } = previewSchedule(rules, await pricesTimeZone(), new Date(), { count: 1 });
  if (problems.length > 0) return { ok: false, problems };
  await writeSetting(PRICES_SCHEDULE_KEY, syncScheduleSchema.parse({ rules }), null, ctx.userId);
  return { ok: true };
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
