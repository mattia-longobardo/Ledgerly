// The figures of the year: each type with an allowance against it, what the year came to
// altogether, and what is left as of the last payslip (PERS-753).
import { Card } from "@ledgerly/ui/card";
import { cn } from "@ledgerly/ui/cn";
import { KindCard, ShareBar, YearCard } from "./kind-card";
import { COLOR_FILL, colorOf, nameOf } from "./kinds";
import { bareDays, cardOf, daysLeft, daysOf, monthYear, type Say, shareOf, type View } from "./words";

export function YearCards({ view, year, say }: { view: View; year: number; say: Say }) {
  const { text } = say;
  return (
    <div className="grid gap-4 @4xl:grid-cols-2 @6xl:grid-cols-4">
      {view.balances.map((balance) => {
        const planned = balance.residual.plannedMinutes;
        return (
          <KindCard
            key={balance.typeId}
            label={nameOf(view.types, balance.typeId)}
            {...cardOf(say, balance)}
            plannedNote={planned > 0 ? text("cards.planned", { amount: daysOf(say, planned) }) : null}
            fill={COLOR_FILL[colorOf(view.types, balance.typeId)]}
            testId="balance-card"
          />
        );
      })}
      <TakenCard view={view} year={year} say={say} />
      <LeftCard view={view} say={say} />
    </div>
  );
}

/** What the year came to altogether (N5): every type, and the two halves of it. */
function TakenCard({ view, year, say }: { view: View; year: number; say: Say }) {
  const { text } = say;
  const stated = view.balances.flatMap((one) =>
    one.allowanceMinutes === null ? [] : [one.allowanceMinutes],
  );
  const granted = stated.length === 0 ? null : stated.reduce((sum, one) => sum + one, 0);
  const { takenMinutes, plannedMinutes, totalMinutes } = view.totals;
  return (
    <YearCard
      label={text("cards.takenTitle", { year })}
      aside={
        granted === null ? text("cards.noTotal") : text("cards.ofTotal", { total: daysOf(say, granted) })
      }
      value={bareDays(say, totalMinutes)}
      unit={text("cards.daysTaken")}
      testId="taken-card"
    >
      <ShareBar
        takenShare={shareOf(takenMinutes, granted, totalMinutes)}
        plannedShare={shareOf(plannedMinutes, granted, totalMinutes)}
        fill="bg-primary"
      />
      <p className="text-sm text-muted tabular-nums">
        {text("cards.split", {
          taken: daysOf(say, takenMinutes),
          planned: daysOf(say, plannedMinutes),
        })}
      </p>
      <ul className="flex flex-wrap gap-x-3 text-xs text-faint tabular-nums">
        {view.totals.byType.map((share) => (
          <li key={share.typeId} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-xs", COLOR_FILL[colorOf(view.types, share.typeId)])}
            />
            {nameOf(view.types, share.typeId)} {daysOf(say, share.minutes)}
          </li>
        ))}
      </ul>
    </YearCard>
  );
}

/** What each type has left as of the last payslip there is, and the month of use it counts through. */
function LeftCard({ view, say }: { view: View; say: Say }) {
  const { text } = say;
  const { through, rows } = daysLeft(view);
  return (
    <Card className="flex min-w-0 flex-col gap-2.5" data-testid="days-left">
      <span className="text-sm font-medium text-muted">
        {through === null ? text("left.title") : text("left.until", { month: monthYear(say, through) })}
      </span>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <li key={row.typeId} className="flex items-baseline justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm text-muted">
              <span
                aria-hidden="true"
                className={cn("size-2 rounded-xs", COLOR_FILL[colorOf(view.types, row.typeId)])}
              />
              {nameOf(view.types, row.typeId)}
            </span>
            <span className="font-semibold tabular-nums">
              {row.minutes === null ? bareDays(say, null) : daysOf(say, row.minutes)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
