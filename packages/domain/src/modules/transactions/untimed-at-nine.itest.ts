// Migration 0092: every movement without a time of day at 09:00 of its day, in the person's zone,
// and the leg written for a giroconto on its leg's instant. Synthetic data only.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getPool } from "../../platform/db/client";
import { closeDatabase, resetDatabase } from "../../../../../test/db";
import { createTestUser } from "../../../../../test/users";

const MIGRATION = readFileSync(join(process.cwd(), "drizzle/0092_untimed_at_nine.sql"), "utf8").split(
  "--> statement-breakpoint",
);

async function query<T>(text: string, values: unknown[] = []): Promise<T[]> {
  return (await getPool().query(text, values)).rows as T[];
}

async function migrate(): Promise<void> {
  for (const statement of MIGRATION) await query(statement);
}

let userId: string;
let accountId: string;

beforeEach(async () => {
  await resetDatabase();
  userId = (await createTestUser()).id;
  [{ id: accountId }] = await query<{ id: string }>(
    `insert into accounts (user_id, name, type) values ($1, 'Conto', 'checking') returning id`,
    [userId],
  );
});

afterAll(closeDatabase);

/** A movement at `at`, with or without a known time; `twinOf` makes it the leg written for another. */
async function movement(at: string, timeKnown: boolean, twinOf: string | null = null) {
  const [row] = await query<{ id: string }>(
    `insert into transactions (user_id, account_id, occurred_at, time_known, amount_cents, type, origin, twin_of)
     values ($1, $2, $3, $4, -100, 'transfer', 'manual', $5) returning id`,
    [userId, accountId, at, timeKnown, twinOf],
  );
  return row.id;
}

async function stored(id: string) {
  const [row] = await query<{ at: Date; known: boolean }>(
    `select occurred_at as at, time_known as known from transactions where id = $1`,
    [id],
  );
  return { at: row.at.toISOString(), known: row.known };
}

describe("migration 0092, 09:00 for the movements without a time", () => {
  it("puts them at 09:00 of their own day in Rome, winter and summer, and leaves the timed ones", async () => {
    const winter = await movement("2026-11-10T11:00:00Z", false);
    const summer = await movement("2026-07-05T10:00:00Z", false);
    const timed = await movement("2026-11-08T13:32:00Z", true);
    await migrate();
    expect(await stored(winter)).toEqual({ at: "2026-11-10T08:00:00.000Z", known: true });
    expect(await stored(summer)).toEqual({ at: "2026-07-05T07:00:00.000Z", known: true });
    expect(await stored(timed)).toEqual({ at: "2026-11-08T13:32:00.000Z", known: true });
  });

  it("gives a written leg the instant of its leg, timed or moved to 09:00", async () => {
    const timedLeg = await movement("2026-11-08T13:32:00Z", true);
    const twinOfTimed = await movement("2026-11-08T13:32:00Z", false, timedLeg);
    const untimedLeg = await movement("2026-11-10T11:00:00Z", false);
    const twinOfUntimed = await movement("2026-11-10T11:00:00Z", false, untimedLeg);
    await migrate();
    expect(await stored(twinOfTimed)).toEqual({ at: "2026-11-08T13:32:00.000Z", known: true });
    expect(await stored(twinOfUntimed)).toEqual({ at: "2026-11-10T08:00:00.000Z", known: true });
  });

  it("changes nothing when it runs again", async () => {
    const id = await movement("2026-11-10T11:00:00Z", false);
    await migrate();
    const once = await stored(id);
    await migrate();
    expect(await stored(id)).toEqual(once);
  });
});
