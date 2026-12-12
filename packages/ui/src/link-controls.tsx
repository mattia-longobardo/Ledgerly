// The controls whose state is the address (spec §8.4): segmented links, the period stepper and a
// checkbox link. Generic, so every screen and module draws them from here (audit ACC-11).
import type { ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "./cn";
import { Link, ShallowLink } from "./router";
import { type Params, withParams } from "./url";

/**
 * The design's segmented switches (range, span, chart mode, grain) as links rather than state: the
 * choice lives in the URL, so the server renders it and the control works before any JavaScript
 * has run (spec §8.4, every static control of the prototype works).
 */
export function LinkTabs({
  label,
  path,
  params,
  name,
  current,
  options,
  shallow = false,
}: {
  label: string;
  path: string;
  params: Params;
  name: string;
  current: string;
  /** `count`, when given, is shown after the label the way the filter chips show theirs. */
  options: readonly { value: string; label: ReactNode; count?: number }[];
  /** Only the address changes ({@link ShallowLink}): for a choice the screen draws from what it already read. */
  shallow?: boolean;
}) {
  const Anchor = shallow ? ShallowLink : Link;
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-seg bg-hover p-0.5"
    >
      {options.map((option) => (
        <Anchor
          key={option.value}
          href={withParams(path, params, { [name]: option.value })}
          aria-current={option.value === current ? "true" : undefined}
          className={cn(
            "focus-ring inline-flex h-6 items-center rounded-tag px-2.5 text-sm font-medium whitespace-nowrap",
            option.value === current ? "bg-card text-fg shadow-pressed" : "text-muted hover:text-fg",
          )}
        >
          {option.label}
          {option.count !== undefined && (
            <span className="ml-1.5 text-micro text-muted tabular-nums">{option.count}</span>
          )}
        </Anchor>
      ))}
    </div>
  );
}

/**
 * Previous · period · next · Latest. "Next" is disabled on the period still running, so the
 * control can never walk into the future.
 */
export function PeriodStepper({
  label,
  path,
  params,
  offset,
  periodLabel,
  previousLabel,
  nextLabel,
  latestLabel,
}: {
  label: string;
  path: string;
  params: Params;
  offset: number;
  /** Text, or the control that opens a date picker: in the design the period label is the button. */
  periodLabel: ReactNode;
  previousLabel: string;
  nextLabel: string;
  latestLabel: string;
}) {
  const step = (to: number) => withParams(path, params, { off: to === 0 ? "" : String(to) });
  const atLatest = offset <= 0;
  const arrow = "focus-ring grid size-7 place-items-center rounded-ctl border border-border bg-card";

  return (
    <div role="group" aria-label={label} className="inline-flex items-center gap-2">
      <Link href={step(offset + 1)} aria-label={previousLabel} className={cn(arrow, "hover:bg-hover")}>
        <ChevronLeft aria-hidden className="size-3.5" />
      </Link>
      <span className="min-w-[150px] text-center text-sm font-medium">{periodLabel}</span>
      {atLatest ? (
        // A disabled control, not a decorated span: `aria-label` on a span with no role is
        // prohibited (WCAG 4.1.2), and a screen reader would read it as nothing at all.
        <button type="button" disabled aria-label={nextLabel} className={cn(arrow, "text-faint")}>
          <ChevronRight aria-hidden className="size-3.5" />
        </button>
      ) : (
        <Link href={step(offset - 1)} aria-label={nextLabel} className={cn(arrow, "hover:bg-hover")}>
          <ChevronRight aria-hidden className="size-3.5" />
        </Link>
      )}
      {!atLatest && (
        <Link
          href={step(0)}
          className="focus-ring inline-flex min-h-6 items-center rounded-xs text-sm font-medium text-accent hover:underline"
        >
          {latestLabel}
        </Link>
      )}
    </div>
  );
}

/**
 * A checkbox that is really a link, the shape the Expenses filter bar already uses: a server
 * component cannot hold state, so the query string is the state and the glyph draws it.
 */
export function ToggleLink({
  label,
  path,
  params,
  name,
  on,
}: {
  label: string;
  path: string;
  params: Params;
  /** The query parameter it turns on and off; `"1"` means on. */
  name: string;
  on: boolean;
}) {
  return (
    <Link
      href={withParams(path, params, { [name]: on ? "" : "1" })}
      aria-current={on ? "true" : undefined}
      className={cn(
        "focus-ring inline-flex h-[30px] items-center gap-1.5 rounded-ctl border bg-card px-2.5 text-sm font-medium hover:bg-hover",
        on ? "border-accent" : "border-border",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-3.5 shrink-0 place-items-center rounded-sm border",
          on ? "border-primary bg-primary text-primary-fg" : "border-border2",
        )}
      >
        {on && <Check className="size-2.5" />}
      </span>
      {label}
    </Link>
  );
}
