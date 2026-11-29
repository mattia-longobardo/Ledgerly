import type { ReactNode } from "react";
import { Card } from "@ledgerly/ui/card";
import { cn } from "@ledgerly/ui/cn";

/**
 * The card of one type with an allowance: the days taken and planned in the year against the
 * allowance (PERS-753), a bar split between the two, and what accrues. What is left is in the
 * «Days left» card, beside the payslip it was printed on.
 */
export function KindCard({
  label,
  allowanceNote,
  value,
  valueUnit,
  takenNote,
  plannedNote,
  basisNote,
  accrualNotes = [],
  takenShare,
  plannedShare,
  fill,
  testId,
}: {
  label: string;
  /** "26 days / year", or an empty string when nobody has stated an allowance. */
  allowanceNote: string;
  /** The residual, already formatted, or the "—" of an unknown one. */
  value: string;
  valueUnit: string;
  takenNote: string;
  plannedNote: string | null;
  /** Where the figures came from, in the user's own words; empty when the card has nothing to add. */
  basisNote: string;
  /** What a month grants and what the year will hand on, one line each (N5.1); none when unknown. */
  accrualNotes?: string[];
  /** 0–1 of the bar each part fills; they are clamped so the two together never exceed it. */
  takenShare: number;
  plannedShare: number;
  /** The fill class of the type's colour: the taken part of the bar wears it. */
  fill: string;
  testId: string;
}) {
  return (
    <YearCard label={label} aside={allowanceNote || null} value={value} unit={valueUnit} testId={testId}>
      <ShareBar takenShare={takenShare} plannedShare={plannedShare} fill={fill} />
      <div className="flex flex-wrap gap-x-3 text-sm text-muted tabular-nums">
        <span>{takenNote}</span>
        {plannedNote && <span>{plannedNote}</span>}
      </div>
      {accrualNotes.length > 0 && (
        <ul
          className="flex flex-col gap-0.5 text-sm text-muted tabular-nums"
          data-testid={`${testId}-accrual`}
        >
          {accrualNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {basisNote && <p className="text-xs text-faint">{basisNote}</p>}
    </YearCard>
  );
}

/**
 * What every card of the year's figures shares (audit UI-TOF-3): a label with a note beside it, the
 * figure in large type with its unit, and below them whatever the card has to say — the slot.
 */
export function YearCard({
  label,
  aside,
  value,
  unit,
  testId,
  children,
}: {
  label: string;
  /** Beside the label, on the right: "26 days / year", or nothing. */
  aside: string | null;
  value: string;
  unit: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-2.5" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-muted">{label}</span>
        {aside !== null && <span className="text-sm text-muted tabular-nums">{aside}</span>}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="text-kpi font-semibold tracking-title tabular-nums">{value}</span>
        <span className="text-muted">{unit}</span>
      </div>
      {children}
    </Card>
  );
}

/** Taken and planned as two parts of one bar, each a 0–1 share; clamped so they never overflow it. */
export function ShareBar({
  takenShare,
  plannedShare,
  fill,
}: {
  takenShare: number;
  plannedShare: number;
  /** The fill class of the taken part. */
  fill: string;
}) {
  const taken = clamp(takenShare);
  const planned = clamp(Math.min(plannedShare, 1 - taken));
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-track">
      <div className={cn("h-full", fill)} style={{ width: `${taken * 100}%` }} />
      <div className="h-full bg-accent opacity-45" style={{ width: `${planned * 100}%` }} />
    </div>
  );
}

function clamp(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
}
