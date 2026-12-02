"use client";

// When a job with its own rules runs (PERS-822, `instrument-prices`): the schedule control of the
// connections, previewed and saved through `/api/v1/server/jobs/{name}/schedule`, on the instance's clock.
import { server } from "@ledgerly/api-contract/settings";
import { ApiError, call } from "@ledgerly/api-client";
import { invalidate } from "@ledgerly/ui/data";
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
    <ScheduleControl
      name={name}
      schedule={view.schedule}
      recommended={RECOMMENDED}
      next={view.next}
      timeZone={view.timeZone}
      save={save}
      preview={preview}
    />
  );
}
