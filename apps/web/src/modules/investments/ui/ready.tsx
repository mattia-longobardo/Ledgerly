"use client";

// A read of a screen's content, inside its page: its skeleton while it is read, the refusal with «Try
// again», then the content.
import type { ReactNode } from "react";
import type { ApiState } from "@ledgerly/ui/data";
import { Loaded } from "@ledgerly/ui/loaded";

export function Ready<T>({
  state,
  skeleton,
  children,
}: {
  state: ApiState<T>;
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (state.data === undefined && !state.error) return <>{skeleton}</>;
  return <Loaded state={state}>{children}</Loaded>;
}
