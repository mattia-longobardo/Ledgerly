import { and, eq, inArray, max } from "drizzle-orm";
import { getDb } from "../db";
import { jobRuns } from "./schema";

/** When the last run of `job` asked by one of `tiers` started (any outcome); null when none did. */
export async function lastStartedAt(
  job: string,
  tiers: readonly ("minute" | "hourly" | "daily" | "monthly" | "manual")[],
): Promise<Date | null> {
  const [row] = await getDb()
    .select({ at: max(jobRuns.startedAt) })
    .from(jobRuns)
    .where(and(eq(jobRuns.job, job), inArray(jobRuns.tier, [...tiers])));
  return row?.at ?? null;
}
