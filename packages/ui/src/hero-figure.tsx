import type { ReactNode } from "react";
import { cn } from "./cn";
import { type Tone, TONE_TEXT } from "./tone";

/**
 * The large figure at the head of a detail page (audit UI-PCK-2, UI-DS-5): what it is, the figure,
 * what it means, and on the right a second figure it is measured against. `captionId` makes the
 * caption the section's heading; `extra` sits beside the figure (a rate); `valueData` are the figure's
 * `data-*` attributes.
 */
export function HeroFigure({
  caption,
  value,
  tone,
  note,
  aside,
  captionId,
  extra,
  valueData,
}: {
  caption: ReactNode;
  value: string;
  tone?: Tone;
  note?: ReactNode;
  aside?: { label: string; value: string };
  captionId?: string;
  extra?: ReactNode;
  valueData?: Record<`data-${string}`, string>;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        {captionId ? (
          <h2 id={captionId} className="flex flex-wrap items-center gap-2 text-sm text-muted">
            {caption}
          </h2>
        ) : (
          <p className="text-sm text-muted">{caption}</p>
        )}
        <p {...valueData} className="flex flex-wrap items-baseline gap-x-3">
          <span
            className={cn("text-hero font-semibold tracking-title tabular-nums", tone && TONE_TEXT[tone])}
          >
            {value}
          </span>
          {extra}
        </p>
        {note && <p className="text-sm text-muted">{note}</p>}
      </div>
      {aside && (
        <div className="flex flex-col items-end gap-0.5 text-right">
          <span className="text-sm text-muted">{aside.label}</span>
          <span className="text-lg font-semibold tabular-nums">{aside.value}</span>
        </div>
      )}
    </div>
  );
}
