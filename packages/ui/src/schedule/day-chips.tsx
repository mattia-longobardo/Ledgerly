"use client";

// The days of a rule: several can be on, so a group of toggles in the look of `Segmented`, the app's
// segmented control (PERS-822: filter chips here looked like nothing else in the dialog).
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { LAST_DAY } from "@ledgerly/api-contract/settings";
import { useTranslations } from "use-intl";
import { cn } from "../cn";
import { SEGMENT_ITEM, SEGMENT_TRACK } from "../segmented";
import { weekdayNames } from "./describe";

const sorted = (values: string[]) => values.map(Number).sort((left, right) => left - right);

export function WeekdayChips({
  label,
  locale,
  weekdays,
  onChange,
}: {
  label: string;
  locale: string;
  weekdays: number[];
  onChange: (weekdays: number[]) => void;
}) {
  const short = weekdayNames(locale);
  const long = weekdayNames(locale, "long");
  return (
    <ToggleGroup
      multiple
      aria-label={label}
      value={weekdays.map(String)}
      onValueChange={(values) => onChange(sorted(values))}
      className={cn("inline-flex flex-wrap gap-0.5 self-start", SEGMENT_TRACK)}
    >
      {short.map((name, index) => (
        <Toggle
          key={name}
          value={String(index + 1)}
          aria-label={long[index]}
          className={cn(SEGMENT_ITEM, "min-w-10")}
        >
          {name}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

const MONTH_DAYS = Array.from({ length: 31 }, (_day, index) => index + 1);

export function MonthDayChips({
  label,
  monthDays,
  onChange,
}: {
  label: string;
  monthDays: number[];
  onChange: (monthDays: number[]) => void;
}) {
  const text = useTranslations("settings.integrations.scheduleControl");
  return (
    <ToggleGroup
      multiple
      aria-label={label}
      value={monthDays.map(String)}
      onValueChange={(values) => onChange(sorted(values))}
      className={cn("grid grid-cols-7 gap-0.5", SEGMENT_TRACK)}
    >
      {MONTH_DAYS.map((day) => (
        <Toggle key={day} value={String(day)} className={cn(SEGMENT_ITEM, "px-0 tabular-nums")}>
          {day}
        </Toggle>
      ))}
      <Toggle value={String(LAST_DAY)} className={cn(SEGMENT_ITEM, "col-span-3")}>
        {text("days.lastLong")}
      </Toggle>
    </ToggleGroup>
  );
}
