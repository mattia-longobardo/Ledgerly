"use client";

// The plan chosen (docs/design/investments-plans-ux.md §3, direction A): its name and state, its
// cadence, four figures — amount, next execution, carry, debit account — and its instruments by
// weight. «Edit» beside the name, pause and end in the menu; a paused plan or one with no amount says
// so in a banner with its action. Every figure is the server's (`GET /investments/{accountId}/plans`).
import { PALETTE } from "@ledgerly/design-tokens";
import { useTranslations } from "next-intl";
import { lazy, Suspense, useState } from "react";
import { accounts as accountRoutes } from "@ledgerly/api-contract/accounts";
import { formatDate, formatDecimalText, NULL_DISPLAY } from "@ledgerly/format/format";
import { Badge } from "@ledgerly/ui/badge";
import { Banner } from "@ledgerly/ui/banner";
import { Button, LinkButton } from "@ledgerly/ui/button";
import { Card } from "@ledgerly/ui/card";
import { CompositionParts } from "@ledgerly/ui/composition-card";
import { useApi } from "@ledgerly/ui/data";
import { Stat, StatGrid } from "@ledgerly/ui/stat";
import { StatusBadge } from "@ledgerly/ui/status-badge";
import { setPlanState } from "../../plan-calls";
import { useOutcome } from "../dialog-kit";
import type { ServicePage } from "../service/service-view";
import { PlanMenu } from "./plan-menu";
import { amountText, type Plan, PLAN_TONES, type PlansText, scheduleText } from "./plan-words";

const PlanDialog = lazy(() => import("./plan-dialog").then((one) => ({ default: one.PlanDialog })));

/** «Fee 2,95 €», «Fee 0,19 %» or «No fee». */
function feeText(plan: Plan, text: PlansText, page: ServicePage): string {
  if (plan.fee === null) return text("stats.noFee");
  const fee =
    plan.fee.amount !== null
      ? amountText(plan.fee.amount, plan.currency, page.say.format)
      : `${formatDecimalText(plan.fee.rate ?? "0", page.say.format, { min: 0, max: 4 })} %`;
  return text("stats.fee", { fee });
}

/** «every month on day 5 · from 5 Jan 2026 · to …». */
function cadenceText(plan: Plan, text: PlansText, page: ServicePage): string {
  const day = (date: string) => formatDate(date, "long", page.say.locale);
  return [
    scheduleText(plan, text),
    text("since", { date: day(plan.startOn) }),
    plan.endOn === null ? null : text("until", { date: day(plan.endOn) }),
  ]
    .filter((one) => one !== null)
    .join(" · ");
}

function DebitStat({ plan, onChoose }: { plan: Plan; onChoose?: () => void }) {
  const text = useTranslations("investments.plans");
  const list = useApi(accountRoutes.listAccounts, { query: {} }).data?.accounts;
  if (plan.debitAccountId === null)
    return (
      <div className="flex flex-col">
        <dt className="text-sm text-muted">{text("stats.debit")}</dt>
        <dd className="font-semibold">{text("stats.debitNone")}</dd>
        {onChoose && (
          <dd>
            <LinkButton onClick={onChoose}>{text("stats.debitChoose")}</LinkButton>
          </dd>
        )}
      </div>
    );
  const name = list?.find((one) => one.id === plan.debitAccountId)?.name ?? NULL_DISPLAY;
  return <Stat label={text("stats.debit")} value={name} note={text("stats.debitNote")} />;
}

function PlanStats({ page, plan, onEdit }: { page: ServicePage; plan: Plan; onEdit?: () => void }) {
  const text = useTranslations("investments.plans");
  const { format, locale } = page.say;
  return (
    <StatGrid columns={plan.amount === null ? 3 : 4}>
      {plan.amount !== null && (
        <Stat
          label={text("stats.amount")}
          value={amountText(plan.amount, plan.currency, format)}
          note={feeText(plan, text, page)}
        />
      )}
      <Stat
        label={text("stats.next")}
        value={plan.nextDueOn === null ? NULL_DISPLAY : formatDate(plan.nextDueOn, "long", locale)}
        note={plan.nextDueOn === null ? undefined : text("stats.nextNote")}
      />
      <Stat
        label={text("stats.carry")}
        value={amountText(plan.carry, plan.currency, format)}
        note={text("stats.carryNote")}
      />
      <DebitStat plan={plan} onChoose={onEdit} />
    </StatGrid>
  );
}

/** The instruments with their weight: the bar and the rows of a composition, no bar for one. */
function PlanParts({ page, plan }: { page: ServicePage; plan: Plan }) {
  const parts = plan.instruments.map((one, index) => ({
    key: one.assetId,
    label: one.name,
    color: PALETTE[index % PALETTE.length],
    share: Number(one.weight) / 100,
    cells: [
      one.mic ?? "",
      `${formatDecimalText(one.weight, page.say.format, { min: 0, max: 2 })} %`,
    ] as const,
    data: { "data-testid": "plan-instrument" },
  }));
  return <CompositionParts parts={parts} muted={0} />;
}

/** The banner of a plan that makes no execution: no amount yet, or paused. */
function PlanBanner({ page, plan, onEdit }: { page: ServicePage; plan: Plan; onEdit: () => void }) {
  const text = useTranslations("investments.plans");
  const outcome = useOutcome();
  if (plan.state === "ended") return null;
  if (plan.amount === null)
    return (
      <Banner
        tone="warn"
        testId="plan-banner"
        title={text("amountMissing")}
        action={
          <Button
            size="sm"
            variant="primary"
            onClick={onEdit}
            aria-label={text("setAmountOf", { name: plan.name })}
          >
            {text("setAmount")}
          </Button>
        }
      >
        {text("amountMissingNote")}
      </Banner>
    );
  if (plan.state !== "paused") return null;
  return (
    <Banner
      tone="warn"
      testId="plan-banner"
      title={text("states.paused")}
      action={
        <Button
          size="sm"
          variant="primary"
          onClick={async () => outcome(await setPlanState(page.id, plan.id, "active"), text("resumed"))}
        >
          {text("resume")}
        </Button>
      }
    >
      {text("pausedNote", { carry: amountText(plan.carry, plan.currency, page.say.format) })}
    </Banner>
  );
}

export function PlanCard({ page, plan }: { page: ServicePage; plan: Plan }) {
  const text = useTranslations("investments.plans");
  const [editing, setEditing] = useState(false);
  // An archived plan is read only, like an ended one: its menu puts it back (PERS-834).
  const live = plan.state !== "ended" && !plan.archived;
  const edit = live ? () => setEditing(true) : undefined;
  return (
    <Card data-testid="plan-card" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{plan.name}</h2>
            <StatusBadge status={plan.state} tones={PLAN_TONES}>
              {text(`states.${plan.state}`)}
            </StatusBadge>
            {plan.archived && <Badge tone="neutral">{text("archivedBadge")}</Badge>}
            {plan.amount === null && live && <Badge tone="warn">{text("amountMissing")}</Badge>}
          </div>
          <p className="text-sm text-muted">{cadenceText(plan, text, page)}</p>
        </div>
        <div className="flex items-center gap-2">
          {live && (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              {text("edit")}
            </Button>
          )}
          <PlanMenu page={page} plan={plan} />
        </div>
      </div>
      {live && <PlanBanner page={page} plan={plan} onEdit={() => setEditing(true)} />}
      <PlanStats page={page} plan={plan} onEdit={edit} />
      <PlanParts page={page} plan={plan} />
      {editing && (
        <Suspense fallback={null}>
          <PlanDialog context={page.context} plan={plan} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </Card>
  );
}
