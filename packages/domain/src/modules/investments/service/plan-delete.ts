// The end of a purchase plan the person no longer wants (PERS-834): a plan with nothing confirmed goes,
// with its proposals; one with a confirmed execution stays, archived (`updatePlan`, `archived`).
import { and, eq, isNotNull, or } from "drizzle-orm";
import { getDb } from "../../../platform/db/client";
import { userScoped } from "../../../platform/db/scope";
import { investmentOperations, investmentPlanRunLines, investmentPlanRuns, investmentPlans } from "../schema";
import { requirePlan } from "./plans";
import { InvestmentError, type WriteCtx } from "./types";

/**
 * Deletes a plan with nothing confirmed (PERS-834): its proposals and skipped dates go with it. A plan
 * with a confirmed execution is refused, `has_executions`: its purchases keep their plan; archive it.
 */
export async function deletePlan(ctx: WriteCtx, accountId: string, planId: string): Promise<void> {
  const plan = await requirePlan(ctx, accountId, planId);
  await getDb().transaction(async (transaction) => {
    // The plan's runs locked first: a confirmation that lands meanwhile waits, then the check sees it.
    // Postgres locks no nullable side of an outer join, so the check below takes no lock itself.
    await transaction
      .select({ id: investmentPlanRuns.id })
      .from(investmentPlanRuns)
      .where(eq(investmentPlanRuns.planId, plan.id))
      .for("update");
    const [confirmed] = await transaction
      .select({ id: investmentPlanRuns.id })
      .from(investmentPlanRuns)
      .leftJoin(investmentOperations, eq(investmentOperations.planRunId, investmentPlanRuns.id))
      .leftJoin(investmentPlanRunLines, eq(investmentPlanRunLines.runId, investmentPlanRuns.id))
      .where(
        and(
          eq(investmentPlanRuns.planId, plan.id),
          or(
            eq(investmentPlanRuns.state, "recorded"),
            isNotNull(investmentOperations.id),
            isNotNull(investmentPlanRunLines.eventId),
          ),
        ),
      )
      .limit(1);
    if (confirmed) throw new InvestmentError("has_executions");
    await transaction
      .delete(investmentPlans)
      .where(and(eq(investmentPlans.id, plan.id), userScoped(ctx).owns(investmentPlans)));
  });
}
