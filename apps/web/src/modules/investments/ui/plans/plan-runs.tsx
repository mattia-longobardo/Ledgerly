"use client";

// The executions of one plan (PERS-681 §7; plans UX §3.3): the open ones on top, highlighted — pending,
// waiting for prices, to confirm —, then the history, newest first, discarded and expired quieter, six
// at first. Each with what it buys, what it spent and what passes to the next, and the bank movement
// found for it (E7). Read from `…/plans/{planId}/runs`; every figure is the server's, none is summed here.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { quantityText } from "@ledgerly/domain/investments/client";
import { formatDate, NULL_DISPLAY } from "@ledgerly/format/format";
import { Badge } from "@ledgerly/ui/badge";
import { Button } from "@ledgerly/ui/button";
import { Card } from "@ledgerly/ui/card";
import { cn } from "@ledgerly/ui/cn";
import { useApi } from "@ledgerly/ui/data";
import { type DataColumn, DataTable } from "@ledgerly/ui/data-table";
import { Loaded } from "@ledgerly/ui/loaded";
import { Link } from "@ledgerly/ui/router";
import { StatusBadge } from "@ledgerly/ui/status-badge";
import { plans } from "@ledgerly/api-contract/investments";
import type { ServicePage } from "../service/service-view";
import { RunActions } from "./run-actions";
import { amountText, isOpen, type Plan, type PlansText, type Run, RUN_TONES } from "./plan-words";

/** The history shown before «Show all». */
const HISTORY_SHOWN = 6;

/** The state, and what the person has to know about it: why it waits, or why it bought nothing. */
function RunState({ run, text }: { run: Run; text: PlansText }) {
  const note = run.reason
    ? text(`reasons.${run.reason}`)
    : run.state === "waiting_price"
      ? text("waitingPrices")
      : null;
  return (
    <span className="flex flex-col items-start gap-1">
      <StatusBadge status={run.state} tones={RUN_TONES}>
        {text(`runStates.${run.state}`)}
      </StatusBadge>
      {note && (
        <span data-testid="run-reason" className="text-xs text-muted">
          {note}
        </span>
      )}
    </span>
  );
}

/** What the execution buys: «A 2 · B 3», the lines in full under «Detail»; a recorded one links to Activity. */
function Purchases({ run, text, page }: { run: Run; text: PlansText; page: ServicePage }) {
  const { format } = page.say;
  const bought = run.lines.filter((line) => line.state === "buy" && line.quantity !== "0");
  return (
    <span className="flex flex-col items-start gap-1">
      <span>
        {bought.length === 0
          ? text("noPurchase")
          : bought
              .map((line) =>
                text("purchaseShort", {
                  name: line.name,
                  quantity: quantityText(line.quantity, null, format),
                }),
              )
              .join(" · ")}
      </span>
      {run.lines.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="focus-ring inline-flex min-h-6 cursor-pointer items-center rounded-sm">
            {text("lines")}
          </summary>
          <ul className="flex flex-col gap-0.5 pt-1">
            {run.lines.map((line) => (
              <li key={line.assetId}>
                {line.state === "buy"
                  ? text("line", {
                      name: line.name,
                      quantity: quantityText(line.quantity, null, format),
                      spent: amountText(line.spent, run.currency, format),
                    })
                  : text("lineNone", { name: line.name, why: text(`lineStates.${line.state}`) })}
              </li>
            ))}
          </ul>
        </details>
      )}
      {run.state === "recorded" && (
        <Link
          href={page.href("activity")}
          className="focus-ring inline-flex min-h-6 items-center rounded-sm text-xs underline hover:no-underline"
        >
          {text("toActivity")}
        </Link>
      )}
    </span>
  );
}

/** The bank movement: «Linked» or «Found» with its day and amount; none found for a recorded one. */
function Debit({ run, text, page }: { run: Run; text: PlansText; page: ServicePage }) {
  if (run.debit === null)
    return run.state === "recorded" ? <span className="text-muted">{text("debitNone")}</span> : NULL_DISPLAY;
  const words = {
    date: formatDate(run.debit.on, "long", page.say.locale),
    amount: amountText(run.debit.amount, run.debit.currency, page.say.format),
  };
  return (
    <span
      data-testid="run-debit"
      className="flex flex-wrap items-center gap-1.5"
      title={run.debit.payee ?? undefined}
    >
      <Badge tone={run.debit.linked ? "pos" : "warn"}>
        {text(run.debit.linked ? "debitBadge.linked" : "debitBadge.found")}
      </Badge>
      <span className="tabular-nums">{text("debitShort", words)}</span>
    </span>
  );
}

function useColumns(page: ServicePage, plan: Plan): DataColumn<Run>[] {
  const text = useTranslations("investments.plans");
  const money = (amount: string | null, run: Run) =>
    amount === null ? NULL_DISPLAY : amountText(amount, run.currency, page.say.format);
  return [
    {
      key: "due",
      header: text("columns.due"),
      card: "title",
      rowHeader: true,
      cell: (run) => formatDate(run.dueOn, "long", page.say.locale),
    },
    { key: "state", header: text("columns.state"), cell: (run) => <RunState run={run} text={text} /> },
    {
      key: "purchases",
      header: text("columns.purchase"),
      cell: (run) => <Purchases run={run} text={text} page={page} />,
    },
    {
      key: "spent",
      header: text("columns.spent"),
      align: "right",
      card: "labelled",
      cell: (run) => <span data-testid="run-spent">{money(run.spent, run)}</span>,
    },
    {
      key: "carryOut",
      header: text("columns.carryOut"),
      align: "right",
      card: "labelled",
      cell: (run) => <span data-testid="run-carry">{money(run.carryOut, run)}</span>,
    },
    {
      key: "debit",
      header: text("columns.debit"),
      cell: (run) => <Debit run={run} text={text} page={page} />,
    },
    {
      key: "actions",
      header: text("columns.actions"),
      hiddenHeader: true,
      align: "right",
      card: "action",
      cell: (run) => <RunActions page={page} plan={plan} run={run} />,
    },
  ];
}

/** An open execution is highlighted; a discarded or expired one is quiet. */
const toneOf = (run: Run) =>
  isOpen(run) ? "bg-sel" : run.state === "skipped" || run.state === "expired" ? "text-muted" : undefined;

function RunsTable({ page, plan, runs }: { page: ServicePage; plan: Plan; runs: readonly Run[] }) {
  const text = useTranslations("investments.plans");
  const columns = useColumns(page, plan);
  const [all, setAll] = useState(false);
  if (runs.length === 0)
    return (
      <p className="text-sm text-muted">
        {plan.nextDueOn === null
          ? text("noRunsYet")
          : text("noRuns", { date: formatDate(plan.nextDueOn, "long", page.say.locale) })}
      </p>
    );
  const open = runs.filter(isOpen);
  const history = runs.filter((run) => !isOpen(run));
  const shown = all ? history : history.slice(0, HISTORY_SHOWN);
  const groups = [
    { key: "open", label: null, rows: open },
    { key: "history", label: open.length > 0 ? text("history") : null, rows: shown },
  ].filter((group) => group.rows.length > 0);
  const attributes = (run: Run) => ({ "data-testid": "plan-run", "data-state": run.state });
  return (
    <div className="-mx-4 flex flex-col">
      <DataTable
        columns={columns}
        groups={groups}
        rowKey={(run) => run.id}
        rowProps={(run) => ({ ...attributes(run), className: toneOf(run) })}
        cardProps={(run) => ({
          ...attributes(run),
          className: cn("flex flex-col gap-2 border-b border-border px-4 py-3 last:border-0", toneOf(run)),
        })}
        testIds={{ table: "plan-runs-table", list: "plan-runs-list" }}
      />
      {!all && history.length > HISTORY_SHOWN && (
        <div className="px-4 pt-3">
          <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
            {text("showAll", { count: runs.length })}
          </Button>
        </div>
      )}
    </div>
  );
}

export function PlanRuns({ page, plan }: { page: ServicePage; plan: Plan }) {
  const text = useTranslations("investments.plans");
  const read = useApi(plans.listPlanRuns, { params: { accountId: page.id, planId: plan.id } });
  return (
    <Card className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">{text("runsTitle")}</h2>
        <span className="text-xs text-muted">{text("runsNote")}</span>
      </div>
      <Loaded state={read}>{(answer) => <RunsTable page={page} plan={plan} runs={answer.runs} />}</Loaded>
    </Card>
  );
}
