"use client";

import { useTranslations } from "next-intl";
import { formatDate, NULL_DISPLAY } from "@ledgerly/format/format";
import { Card, CardHeader } from "@ledgerly/ui/card";
import { cn } from "@ledgerly/ui/cn";
import { type DataColumn, DataTable } from "@ledgerly/ui/data-table";
import { Link } from "@ledgerly/ui/router";
import { Td, TotalRow } from "@ledgerly/ui/table";
import { LINK, StatusBadge } from "./contribution-sections";
import { cents } from "./wire-forms";
import type { Contributions } from "./contribution-setup";
import type { Say } from "@/platform/say";

type Payslip = Contributions["payslips"][number];
type Money = (amount: string | null) => string;

function PayslipLink({ documentId }: { documentId: string | null }) {
  const text = useTranslations("funds.fund.contributions");
  return documentId === null ? null : (
    <Link href={`/payroll/${documentId}`} className={LINK}>
      {text("payslips.open")}
    </Link>
  );
}

const payslipStatus = (one: Payslip) =>
  one.status === null ? null : <StatusBadge status={one.status} reason={one.reason} />;

interface PayslipsProps {
  payslips: Contributions["payslips"];
  totals: Contributions["payslipTotals"];
  label: (year: number, index: number) => string;
  money: Money;
  monthName: (one: Payslip) => string;
}

/** The payslips of the period (§5.3): one line per competence, with its period and its state. */
export function PayslipsCard({
  contributions,
  when,
  say,
  label,
  money,
}: {
  contributions: Contributions;
  when: string;
  say: Say;
  label: (year: number, index: number) => string;
  money: Money;
}) {
  const text = useTranslations("funds.fund.contributions");
  const payroll = useTranslations("payroll");
  const { payslips, payslipTotals: totals } = contributions;
  // A payslip with no month is an extra payment: it takes Payroll's name of its kind.
  const monthName = (one: Payslip) =>
    one.month
      ? formatDate(one.month, "monthYear", say.locale)
      : one.kind === "ordinary"
        ? NULL_DISPLAY
        : payroll(`register.kinds.${one.kind}`, { number: String(one.extraNumber ?? "") });
  const props = { payslips, totals, label, money, monthName };
  return (
    <Card padded={false} className="min-w-0" data-testid="fund-payslips">
      <CardHeader
        title={text("payslips.title")}
        actions={<span className="text-sm text-muted">{text("payslips.hint")}</span>}
      />
      {payslips.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted" data-testid="payslips-empty">
          {text("payslips.empty", { when })}
        </p>
      ) : (
        <PayslipsTable {...props} />
      )}
    </Card>
  );
}

/** The payslips' columns; the three components also make the card's middle line. */
function usePayslipColumns({ label, money, monthName }: PayslipsProps) {
  const text = useTranslations("funds.fund.contributions");
  const parts = (["worker", "employer", "tfr"] as const).map((part): DataColumn<Payslip> => ({
    key: part,
    header: text(`components.${part}`),
    align: "right",
    cell: (one) => money(one[part]),
  }));
  const columns: DataColumn<Payslip>[] = [
    {
      key: "month",
      header: text("payslips.month"),
      cell: (one) => (
        <span className="flex flex-wrap items-center gap-2">
          {monthName(one)}
          <PayslipLink documentId={one.documentId} />
        </span>
      ),
    },
    {
      key: "period",
      header: text("payslips.period"),
      muted: true,
      cell: (one) => label(one.year, one.index),
    },
    ...parts,
    {
      key: "total",
      header: text("total"),
      align: "right",
      className: "font-semibold",
      cell: (one) => money(one.total),
    },
    { key: "status", header: text("payslips.status"), cell: (one) => payslipStatus(one) ?? NULL_DISPLAY },
  ];
  return { columns, parts };
}

function PayslipCard({
  one,
  parts,
  props,
}: {
  one: Payslip;
  parts: readonly DataColumn<Payslip>[];
  props: PayslipsProps;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{props.monthName(one)}</span>
          <span className="text-sm text-muted">{props.label(one.year, one.index)}</span>
        </span>
        <span className="shrink-0 font-semibold tabular-nums">{props.money(one.total)}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm tabular-nums">
        {parts.map((column) => (
          <span key={column.key}>
            {column.header} {column.cell(one)}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {payslipStatus(one) ?? <span />}
        <PayslipLink documentId={one.documentId} />
      </div>
    </>
  );
}

/** A reconciliation line under the payslips' total: its label and its amount in the total column. */
function ReconcileRow({ label, amount, testId, strong }: ReconcileLine) {
  return (
    <tr className={strong ? "h-9 bg-bg font-semibold" : "h-9 text-muted"} data-testid={testId}>
      <th scope="row" className={cn("px-2 text-left first:pl-4", !strong && "font-normal")}>
        {label}
      </th>
      <Td />
      <Td />
      <Td />
      <Td />
      <Td align="right">{amount}</Td>
      <Td />
    </tr>
  );
}

interface ReconcileLine {
  label: string;
  amount: string;
  testId: string;
  strong?: boolean;
}

/**
 * Under the payslips the fund received, what makes them the register's total of the period (PERS-994):
 * the enrolment fees, any other difference, the total paid in; then what is accrued and not yet due.
 */
function useReconcileLines({ totals, money }: Pick<PayslipsProps, "totals" | "money">): ReconcileLine[] {
  const text = useTranslations("funds.fund.contributions");
  const some = (amount: string) => (cents(amount) ?? 0n) !== 0n;
  const lines: (ReconcileLine | false)[] = [
    some(totals.enrollment) && {
      label: text("payslips.enrollment"),
      amount: money(totals.enrollment),
      testId: "payslips-enrollment",
    },
    some(totals.other) && {
      label: text("payslips.other"),
      amount: money(totals.other),
      testId: "payslips-other",
    },
    {
      label: text("payslips.contributions"),
      amount: money(totals.contributions),
      testId: "payslips-contributions",
      strong: true,
    },
    some(totals.estimated) && {
      label: text("payslips.estimated"),
      amount: money(totals.estimated),
      testId: "payslips-estimated",
    },
    some(totals.notDue) && {
      label: text("payslips.notDue"),
      amount: money(totals.notDue),
      testId: "payslips-not-due",
    },
  ];
  return lines.filter((line): line is ReconcileLine => line !== false);
}

/** One line per competence: a table from `md`, a card each below it (DataTable). */
function PayslipsTable(props: PayslipsProps) {
  const text = useTranslations("funds.fund.contributions");
  const { payslips, totals, money } = props;
  const { columns, parts } = usePayslipColumns(props);
  const reconcile = useReconcileLines(props);
  return (
    <DataTable
      columns={columns}
      rows={payslips}
      rowKey={(one) => one.competenceId}
      rowProps={() => ({ "data-testid": "payslip-line" })}
      cardProps={() => ({ "data-testid": "payslip-item" })}
      card={(one) => <PayslipCard one={one} parts={parts} props={props} />}
      footer={
        <>
          <TotalRow label={text("payslips.received")}>
            <Td />
            <Td align="right">{money(totals.worker)}</Td>
            <Td align="right">{money(totals.employer)}</Td>
            <Td align="right">{money(totals.tfr)}</Td>
            <Td align="right">{money(totals.total)}</Td>
            <Td />
          </TotalRow>
          {reconcile.map((line) => (
            <ReconcileRow key={line.testId} {...line} />
          ))}
        </>
      }
      cardFooter={
        <>
          <li className="flex items-center justify-between gap-2 px-4 py-3 font-medium">
            <span>{text("payslips.received")}</span>
            <span className="tabular-nums">{money(totals.total)}</span>
          </li>
          {reconcile.map((line) => (
            <li
              key={line.testId}
              className={cn(
                "flex items-center justify-between gap-2 px-4 py-3",
                line.strong ? "font-medium" : "text-muted",
              )}
            >
              <span>{line.label}</span>
              <span className="tabular-nums">{line.amount}</span>
            </li>
          ))}
        </>
      }
    />
  );
}
