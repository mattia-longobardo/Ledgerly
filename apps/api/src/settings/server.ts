// Users and settings · Admin › Server (rewrite plan R2, spec §7.10): behind the scope `admin` and
// the admin role. The settings are the domain's; the maintenance (backups, jobs, the last export)
// is still the web process's, lent like the guard until R4.
import type { Hono } from "hono";
import { type RouteContract, SETTINGS } from "@ledgerly/api-contract";
import { identityProviderUrl, redactForLog } from "@ledgerly/domain/platform/auth";
import type { Ctx } from "@ledgerly/domain/platform/context";
import { pluginDiagnostics } from "@ledgerly/domain/platform/plugins";
import {
  llmFallbackView,
  oidcView,
  removeLlmFallback,
  removeOidc,
  removeSmtp,
  saveLlmFallback,
  saveOidc,
  saveSmtp,
  sendTestEmail,
  SettingsError,
  smtpView,
  testLlmFallback,
  testOidc,
} from "@ledgerly/domain/platform/settings";
import { SCHEDULE_PREVIEW_COUNT } from "@ledgerly/api-contract";
import { previewSchedule } from "@ledgerly/domain/platform/integrations";
import { pricesScheduleView, pricesTimeZone, savePricesSchedule } from "../investments/prices-job";
import { type ApiEnv, ApiRefusal, type Guard, serve } from "../serve";

const { server } = SETTINGS;

/** The maintenance of the instance, which the web process still holds. */
export interface ServerCases {
  maintenance(): Promise<{
    version: string;
    postgres: string | null;
    lastBackup: { at: Date; size: number } | null;
    backupsKept: number;
    lastExport: { at: Date; users: number; bytes: number } | null;
    nextVersion: string;
  }>;
  backupNow(ctx: Ctx): Promise<{ ok: true; size: number } | { ok: false; error: string }>;
  jobs(ctx: Ctx): Promise<
    {
      name: string;
      tier: "minute" | "hourly" | "daily" | "monthly" | "manual" | "afterSync";
      lastRun: {
        startedAt: Date;
        finishedAt: Date | null;
        status: "running" | "success" | "failed" | "skipped";
        error: string | null;
      } | null;
    }[]
  >;
  /** False when no job has that name. */
  runJob(name: string): Promise<boolean>;
}

const instant = (moment: Date | null) => moment?.toISOString() ?? null;

async function settled<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SettingsError)
      throw new ApiRefusal(error.code === "forbidden" ? "forbidden" : "invalid");
    throw error;
  }
}

async function serverSettings(ctx: Ctx, cases: ServerCases) {
  const [llm, oidc, smtp, maintenance] = await Promise.all([
    llmFallbackView(ctx),
    oidcView(ctx),
    smtpView(ctx),
    cases.maintenance(),
  ]);
  return {
    llm: llm && { ...llm, updatedAt: llm.updatedAt.toISOString() },
    oidc: {
      ...oidc,
      updatedAt: instant(oidc.updatedAt),
      environmentOrigin: identityProviderUrl()?.origin ?? null,
      lastCheck: oidc.lastCheck && { ...oidc.lastCheck, checkedAt: oidc.lastCheck.checkedAt.toISOString() },
    },
    smtp: { ...smtp, updatedAt: instant(smtp.updatedAt) },
    maintenance: {
      ...maintenance,
      lastBackup: maintenance.lastBackup && {
        ...maintenance.lastBackup,
        at: maintenance.lastBackup.at.toISOString(),
      },
      lastExport: instant(maintenance.lastExport?.at ?? null),
      export: maintenance.lastExport && {
        ...maintenance.lastExport,
        at: maintenance.lastExport.at.toISOString(),
      },
    },
  };
}

function serveSettings(app: Hono<ApiEnv>, guard: Guard, cases: ServerCases): void {
  serve(app, guard, server.getServerSettings, ({ ctx }) => settled(() => serverSettings(ctx, cases)));
  serve(app, guard, server.saveLlm, ({ ctx, body }) => settled(() => saveLlmFallback(ctx, body)));
  serve(app, guard, server.testLlm, ({ ctx }) => settled(() => testLlmFallback(ctx)));
  serve(app, guard, server.removeLlm, ({ ctx }) => settled(() => removeLlmFallback(ctx)));
  serve(app, guard, server.saveOidc, ({ ctx, body }) => settled(() => saveOidc(ctx, body)));
  serve(app, guard, server.testOidc, async ({ ctx }) => ({
    outcome: (await settled(() => testOidc(ctx))).outcome,
  }));
  serve(app, guard, server.removeOidc, ({ ctx }) => settled(() => removeOidc(ctx)));
  serve(app, guard, server.saveSmtp, ({ ctx, body }) => settled(() => saveSmtp(ctx, body)));
  serve(app, guard, server.testSmtp, ({ ctx }) => settled(() => sendTestEmail(ctx)));
  serve(app, guard, server.removeSmtp, ({ ctx }) => settled(() => removeSmtp(ctx)));
}

/** Each plugin's row; a plugin that does not answer is `down` in it. `503` when no row can be read. */
async function diagnostics(ctx: Ctx) {
  let plugins: Awaited<ReturnType<typeof pluginDiagnostics>>;
  try {
    plugins = await pluginDiagnostics(ctx.locale);
  } catch (error) {
    console.error("[api] the diagnostics of the plugins failed", redactForLog(error));
    throw new ApiRefusal("unavailable");
  }
  return { plugins: plugins.map((plugin) => ({ ...plugin, at: instant(plugin.at) })) };
}

/** The one job whose times an admin sets (PERS-822); every other job runs on its fixed tier. */
const SCHEDULED_JOB = "instrument-prices";

function scheduledJob(name: string): void {
  if (name !== SCHEDULED_JOB) throw new ApiRefusal("not_found");
}

function serveJobSchedules(app: Hono<ApiEnv>, guard: Guard): void {
  serve(app, guard, server.setJobSchedule, async ({ ctx, params, body }) => {
    scheduledJob(params.name);
    const saved = await savePricesSchedule(ctx, body.rules);
    if (!saved.ok) throw new ApiRefusal("invalid", "schedule");
  });
  serve(app, guard, server.previewJobSchedule, async ({ params, body }) => {
    scheduledJob(params.name);
    const preview = previewSchedule(body.rules, await pricesTimeZone(), new Date(), {
      count: SCHEDULE_PREVIEW_COUNT,
    });
    return { next: preview.next.map((slotAt) => slotAt.toISOString()), problems: preview.problems };
  });
}

function serveMaintenance(app: Hono<ApiEnv>, guard: Guard, cases: ServerCases): void {
  serve(app, guard, server.getDiagnostics, ({ ctx }) => diagnostics(ctx));
  serve(app, guard, server.backUpNow, async ({ ctx }) => {
    const answer = await cases.backupNow(ctx);
    if (!answer.ok)
      throw new ApiRefusal(answer.error === "forbidden" ? "forbidden" : "conflict", answer.error);
    return { size: answer.size };
  });
  serve(app, guard, server.listJobs, async ({ ctx }) => {
    const [jobs, prices] = await Promise.all([cases.jobs(ctx), pricesScheduleView()]);
    return {
      jobs: jobs.map((job) => ({
        ...job,
        lastRun: job.lastRun && {
          ...job.lastRun,
          startedAt: job.lastRun.startedAt.toISOString(),
          finishedAt: instant(job.lastRun.finishedAt),
        },
        schedule:
          job.name === SCHEDULED_JOB
            ? { rules: prices.schedule.rules, timeZone: prices.timeZone, next: instant(prices.next) }
            : null,
      })),
    };
  });
  serve(app, guard, server.runJob, async ({ params }) => {
    if (!(await cases.runJob(params.name))) throw new ApiRefusal("not_found");
  });
}

export function serveServer(app: Hono<ApiEnv>, guard: Guard, cases: ServerCases): readonly RouteContract[] {
  serveSettings(app, guard, cases);
  serveMaintenance(app, guard, cases);
  serveJobSchedules(app, guard);
  return Object.values(server);
}
