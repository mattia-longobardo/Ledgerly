-- Every movement without a time of day gets 09:00 of its own day in the person's zone, as a known
-- time (decided by the owner on 2026-12-08): the readings give a new movement the reading's time,
-- and the old ones need one too. The legs written for a giroconto take their leg's instant.
-- Data only; recovery is the release's dump.
WITH zoned AS (
  SELECT t.id, coalesce(p.time_zone, 'Europe/Rome') AS zone
  FROM "transactions" t
  -- The person's zone; without preferences, the default one (`users/rules.ts`).
  LEFT JOIN "user_preferences" p ON p.user_id = t.user_id
  WHERE NOT t.time_known AND t.twin_of IS NULL
)
UPDATE "transactions" AS t
SET "occurred_at" = ((t.occurred_at AT TIME ZONE z.zone)::date + time '09:00') AT TIME ZONE z.zone,
  "time_known" = true
FROM zoned z
WHERE t.id = z.id;
--> statement-breakpoint
UPDATE "transactions" AS w SET "occurred_at" = l.occurred_at, "time_known" = l.time_known
FROM "transactions" l
WHERE w.twin_of = l.id AND (w.occurred_at, w.time_known) IS DISTINCT FROM (l.occurred_at, l.time_known);
