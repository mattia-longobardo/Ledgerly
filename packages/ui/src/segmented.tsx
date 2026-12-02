"use client";

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";

/** The track and the segments of a segmented control: also the day pickers of a schedule (several on). */
export const SEGMENT_TRACK = "rounded-seg bg-hover p-0.5";
export const SEGMENT_ITEM =
  "focus-ring h-6 rounded-tag px-2.5 text-sm font-medium whitespace-nowrap text-muted data-[pressed]:bg-card data-[pressed]:text-fg data-[pressed]:shadow-pressed";

export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; disabled?: boolean }[];
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(values) => {
        const next = values[0] as T | undefined;
        if (next && next !== value) onChange(next);
      }}
      className={`inline-flex flex-wrap gap-0.5 self-start ${SEGMENT_TRACK}`}
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value} disabled={option.disabled} className={SEGMENT_ITEM}>
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
