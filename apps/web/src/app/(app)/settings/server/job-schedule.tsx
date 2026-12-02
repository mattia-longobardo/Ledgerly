"use client";

// When a job with its own rules runs (PERS-822, `instrument-prices`): the schedule control of the
// connections, previewed and saved through `/api/v1/server/jobs/{name}/schedule`, on the instance's clock.
import { server } from "@ledgerly/api-contract/settings";
import { ApiError, call } from "@ledgerly/api-client";
import type { ReactNode } from "react";
import { invalidate } from "@ledgerly/ui/data";
import { IntlProvider, type AbstractIntlMessages, useLocale, useMessages, useTimeZone } from "use-intl";
import {
  type PreviewSchedule,
  type SaveSchedule,
  ScheduleControl,
  type SyncSchedule,
} from "@ledgerly/ui/schedule";

export interface JobScheduleView {
  schedule: SyncSchedule;
  timeZone: string;
  /** The next run, already written for the reader; null when none is planned. */
  next: string | null;
}

/** What "Use recommended" fills in: the times of PERS-814, the job's default. */
const RECOMMENDED: SyncSchedule = {
  rules: [{ kind: "times", times: ["11:30", "23:30"], days: { kind: "every" } }],
};

type Messages = AbstractIntlMessages;
const isMessages = (value: unknown): value is Messages => typeof value === "object" && value !== null;

/** `base` with the strings of `over` in place of its own, at any depth. */
function overridden(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const own = out[key];
    out[key] = isMessages(value) && isMessages(own) ? overridden(own, value) : value;
  }
  return out;
}

/**
 * The control speaks of syncs (it is the connections'): for a job it reads `settings.jobs.scheduleControl`
 * over `settings.integrations.scheduleControl` — "run", as the rest of the page.
 */
function JobTexts({ children }: { children: ReactNode }) {
  const messages = useMessages();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const settings = messages.settings;
  if (!isMessages(settings) || !isMessages(settings.integrations) || !isMessages(settings.jobs))
    return children;
  const { integrations, jobs } = settings;
  const job = jobs.scheduleControl;
  const control = integrations.scheduleControl;
  if (!isMessages(job) || !isMessages(control)) return children;
  const texts = {
    ...messages,
    settings: { ...settings, integrations: { ...integrations, scheduleControl: overridden(control, job) } },
  };
  return (
    <IntlProvider locale={locale} timeZone={timeZone} messages={texts}>
      {children}
    </IntlProvider>
  );
}

export function JobSchedule({ name, view }: { name: string; view: JobScheduleView }) {
  const preview: PreviewSchedule = (rules) =>
    call(server.previewJobSchedule, { params: { name }, body: rules });
  const save: SaveSchedule = async (rules) => {
    try {
      await call(server.setJobSchedule, { params: { name }, body: rules });
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) return { ok: false };
      throw error;
    }
    await invalidate(server.listJobs);
    return { ok: true };
  };
  return (
    <JobTexts>
      <ScheduleControl
        name={name}
        schedule={view.schedule}
        recommended={RECOMMENDED}
        next={view.next}
        timeZone={view.timeZone}
        save={save}
        preview={preview}
      />
    </JobTexts>
  );
}
