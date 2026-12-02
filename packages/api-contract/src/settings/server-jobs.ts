// Admin › Server · the schedule of a job an admin sets (PERS-822, `instrument-prices`): the rules of
// the connections (docs/scheduler.md), on the instance's clock. Re-exported by `./server`.
import { z } from "zod";
import { defineRoute } from "../route";
import { instant } from "../primitives";
import { SCHEDULE_PREVIEW_COUNT, scheduleProblem, syncScheduleSchema } from "./schedule";

const jobName = z.object({ name: z.string().min(1).max(64) });
const PRICES_RULES = {
  rules: [{ kind: "times" as const, times: ["11:30", "23:30"], days: { kind: "every" as const } }],
};

export const setJobSchedule = defineRoute({
  id: "set_job_schedule",
  method: "PUT",
  path: "/server/jobs/{name}/schedule",
  scope: "admin",
  capability: "server",
  summary: "Saves when a job with a schedule runs, on the instance's clock. No rule is «only by hand».",
  actions: [],
  params: jobName,
  body: syncScheduleSchema,
  response: null,
  status: 204,
  errors: ["invalid", "not_found"],
  example: { params: { name: "instrument-prices" }, body: PRICES_RULES },
});

export const previewJobSchedule = defineRoute({
  id: "preview_job_schedule",
  method: "POST",
  path: "/server/jobs/{name}/schedule/preview",
  scope: "admin",
  capability: "server",
  summary:
    "The next runs of a job's schedule not saved yet, on the instance's clock, and what is wrong with it.",
  actions: [],
  params: jobName,
  body: syncScheduleSchema,
  response: z.object({
    next: z.array(instant()).max(SCHEDULE_PREVIEW_COUNT),
    problems: z.array(scheduleProblem),
  }),
  errors: ["not_found"],
  example: {
    params: { name: "instrument-prices" },
    body: PRICES_RULES,
    response: { next: ["2026-12-02T10:30:00.000Z", "2026-12-02T22:30:00.000Z"], problems: [] },
  },
});
