import { describe, expect, it } from "vitest";
import { DEFAULT_PRICES_SCHEDULE, pricesDue } from "./prices-job";

const at = (iso: string) => new Date(iso);
const due = (
  now: string,
  last: string | null = null,
  schedule = DEFAULT_PRICES_SCHEDULE,
  zone = "Europe/Rome",
) => pricesDue(schedule, zone, at(now), last === null ? null : at(last));

// PERS-814: daily at 12:00 Rome the session of the day was still open, so a close arrived a day late.
// PERS-822: the times are an admin's rules; with none saved, 11:30 and 23:30 as before.
describe("pricesDue", () => {
  it("reads at 11:30 and 23:30 of the instance's clock by default, winter and summer", () => {
    expect(due("2026-12-01T10:30:00Z")).toBe(true);
    expect(due("2026-12-01T22:30:00Z")).toBe(true);
    expect(due("2026-07-01T21:30:00Z")).toBe(true);
    expect(due("2026-12-01T11:30:00Z")).toBe(false);
    expect(due("2026-12-01T23:30:00Z")).toBe(false);
    expect(due("2026-12-01T10:29:00Z")).toBe(false);
  });

  it("runs once a slot: not again once a scheduled run started after it", () => {
    expect(due("2026-12-01T10:30:00Z", "2026-11-30T22:30:05Z")).toBe(true);
    expect(due("2026-12-01T10:31:00Z", "2026-12-01T10:30:01Z")).toBe(false);
    expect(due("2026-12-01T10:44:00Z", "2026-12-01T10:30:01Z")).toBe(false);
  });

  it("still reads a slot a tick reaches late, up to 15 minutes, never older ones", () => {
    expect(due("2026-12-01T10:44:00Z", "2026-11-30T22:30:05Z")).toBe(true);
    expect(due("2026-12-01T10:45:00Z", "2026-11-30T22:30:05Z")).toBe(false);
  });

  it("reads the hour on the given zone, never the server's", () => {
    expect(due("2026-12-01T22:30:00Z", null, DEFAULT_PRICES_SCHEDULE, "UTC")).toBe(false);
    expect(due("2026-12-01T23:30:00Z", null, DEFAULT_PRICES_SCHEDULE, "UTC")).toBe(true);
  });

  it("follows saved rules to the minute, and never runs with none", () => {
    const early = {
      rules: [
        {
          kind: "times" as const,
          times: ["07:05"],
          days: { kind: "weekdays" as const, weekdays: [1, 2, 3, 4, 5] },
        },
      ],
    };
    expect(due("2026-12-01T06:05:00Z", null, early)).toBe(true); // Tuesday 07:05 Rome
    expect(due("2026-12-01T10:30:00Z", null, early)).toBe(false);
    expect(due("2026-12-06T06:05:00Z", null, early)).toBe(false); // Sunday
    expect(due("2026-12-01T10:30:00Z", null, { rules: [] })).toBe(false);
  });
});
