"use client";

// The purchase plans of a manual portfolio (R5d; plans UX §3, direction A): one plan at a time — a pill
// for each plan, then the card of the plan chosen and its executions. The plan chosen is the address's,
// by default the first with one waiting, where «Da fare» sends the person. Read from
// `GET /investments/{accountId}/plans` and `…/plans/{planId}/runs`; every figure is the server's.
import { useTranslations } from "next-intl";
import { lazy, Suspense, useRef, useState } from "react";
import { plans } from "@ledgerly/api-contract/investments";
import { Button } from "@ledgerly/ui/button";
import { cn } from "@ledgerly/ui/cn";
import { useApi } from "@ledgerly/ui/data";
import { Loaded } from "@ledgerly/ui/loaded";
import { Link } from "@ledgerly/ui/router";
import { EmptyState } from "@ledgerly/ui/states";
import type { ServicePage } from "../service/service-view";
import { ToOverview } from "../service/to-overview";
import { PlanCard } from "./plan-card";
import { PlanRuns } from "./plan-runs";
import type { Plan } from "./plan-words";

// The form loads when it opens: the registry's search and the accounts come with it.
const PlanDialog = lazy(() => import("./plan-dialog").then((one) => ({ default: one.PlanDialog })));

/** The plan of the address, or the first with an instalment waiting, or the first. */
function chosenPlan(list: readonly Plan[], wanted: string | null): Plan | null {
  return (
    list.find((plan) => plan.id === wanted) ??
    list.find((plan) => plan.toConfirm + plan.waitingPrice > 0) ??
    list[0] ??
    null
  );
}

const ORDER: Readonly<Record<Plan["state"], number>> = { active: 0, paused: 1, ended: 2 };

/** The plans as pills: active, paused, then ended (quiet); what waits: executions, or an amount to type. */
function PlanPicker({ page, list, chosen }: { page: ServicePage; list: readonly Plan[]; chosen: string }) {
  const text = useTranslations("investments.plans");
  const sorted = [...list].sort((one, other) => ORDER[one.state] - ORDER[other.state]);
  return (
    <nav aria-label={text("picker")} className="min-w-0 flex-1">
      <ul className="flex flex-wrap gap-2">
        {sorted.map((plan) => {
          const waiting =
            plan.toConfirm > 0
              ? {
                  tone: "bg-soft text-accent",
                  shown: String(plan.toConfirm),
                  label: text("toConfirm", { count: plan.toConfirm }),
                }
              : plan.waitingPrice > 0
                ? {
                    tone: "bg-warn-bg text-warn",
                    shown: "!",
                    label: text("waitingPrice", { count: plan.waitingPrice }),
                  }
                : plan.amount === null && plan.state !== "ended"
                  ? { tone: "bg-warn-bg text-warn", shown: "!", label: text("amountMissing") }
                  : null;
          return (
            <li key={plan.id} className="max-w-full">
              <Link
                href={page.href("plans", { plan: plan.id })}
                aria-current={plan.id === chosen ? "page" : undefined}
                data-testid="plan-pill"
                className={cn(
                  "focus-ring inline-flex min-h-8 max-w-full items-center gap-2 rounded-full border border-border px-3 text-sm hover:bg-sel",
                  "aria-[current=page]:border-fg aria-[current=page]:bg-sel aria-[current=page]:font-semibold",
                  plan.state === "ended" && "text-muted",
                )}
              >
                <span className="truncate">
                  {plan.state === "ended" ? text("pickerEnded", { name: plan.name }) : plan.name}
                </span>
                {waiting && (
                  <span className={cn("shrink-0 rounded-full px-1.5 text-xs font-semibold", waiting.tone)}>
                    <span aria-hidden>{waiting.shown}</span>
                    <span className="sr-only">{waiting.label}</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** «New plan», and its form while open. */
function NewPlan({ page, primary }: { page: ServicePage; primary?: boolean }) {
  const text = useTranslations("investments.plans");
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={opener}
        size="sm"
        variant={primary ? "primary" : "secondary"}
        onClick={() => setOpen(true)}
      >
        {text("new")}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <PlanDialog context={page.context} plan={null} onClose={() => setOpen(false)} opener={opener} />
        </Suspense>
      )}
    </>
  );
}

function PlansView({ page, list }: { page: ServicePage; list: readonly Plan[] }) {
  const text = useTranslations("investments.plans");
  if (list.length === 0)
    return (
      <EmptyState
        title={text("emptyTitle")}
        description={text("emptyDescription")}
        actions={<NewPlan page={page} primary />}
      />
    );
  const chosen = chosenPlan(list, page.search.get("plan")) ?? list[0];
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2 max-md:flex-col">
        {list.length > 1 ? <PlanPicker page={page} list={list} chosen={chosen.id} /> : <span />}
        <NewPlan page={page} />
      </div>
      <PlanCard key={`card-${chosen.id}`} page={page} plan={chosen} />
      <PlanRuns key={chosen.id} page={page} plan={chosen} />
    </>
  );
}

function PlansRead({ page }: { page: ServicePage }) {
  const read = useApi(plans.listPlans, { params: { accountId: page.id } });
  return <Loaded state={read}>{(answer) => <PlansView page={page} list={answer.plans} />}</Loaded>;
}

/** Only a manual portfolio has plans (§11.3.3): any other service goes back to its Overview. */
export function PlansTab({ page }: { page: ServicePage }) {
  if (!page.context.portfolio) return <ToOverview page={page} />;
  return <PlansRead page={page} />;
}
