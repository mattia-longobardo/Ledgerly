import { describe, expect, it } from "vitest";
import { pricesDue } from "./prices-job";

// PERS-814: daily at 12:00 Rome the session of the day was still open, so a close arrived a day late.
describe("pricesDue", () => {
  it("reads at the 11:30 and 23:30 ticks of the instance's clock, winter and summer", () => {
    expect(pricesDue(new Date("2026-12-01T10:30:00Z"), "Europe/Rome")).toBe(true);
    expect(pricesDue(new Date("2026-12-01T22:30:00Z"), "Europe/Rome")).toBe(true);
    expect(pricesDue(new Date("2026-07-01T21:30:00Z"), "Europe/Rome")).toBe(true);
    expect(pricesDue(new Date("2026-12-01T11:30:00Z"), "Europe/Rome")).toBe(false);
    expect(pricesDue(new Date("2026-12-01T23:30:00Z"), "Europe/Rome")).toBe(false);
  });

  it("reads the hour on the given zone, never the server's", () => {
    expect(pricesDue(new Date("2026-12-01T22:30:00Z"), "UTC")).toBe(false);
    expect(pricesDue(new Date("2026-12-01T23:30:00Z"), "UTC")).toBe(true);
  });
});
