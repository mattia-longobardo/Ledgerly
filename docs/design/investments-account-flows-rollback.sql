-- Recovery of migration 0087_portfolio_account_flows (PERS-815), with the image before it running
-- again: each giroconto of a manual portfolio's account that was the leg of a typed deposit or
-- withdrawal is the Investments leg again, and the deposit names it again. Matched by account, signed
-- amount and civil day (Europe/Rome), the leg's own rule (PERS-651: the deposit's day at noon).
-- Run in one transaction; check the counts before COMMIT (production, 01/12/2026: 4 legs).
BEGIN;

WITH typed AS (
  SELECT e."id" AS event_id, a."account_id", e."on", o."amount_cents"
  FROM "investment_events" AS e
  JOIN "investment_accounts" AS a ON a."id" = e."investment_account_id"
  JOIN "investment_operations" AS o ON o."event_id" = e."id" AND o."leg" = 'main'
  WHERE a."provider" = 'portfolio' AND e."origin" = 'manual' AND e."leg_transaction_id" IS NULL
    AND o."kind" IN ('deposit', 'withdrawal')
), legs AS (
  SELECT DISTINCT ON (typed.event_id) typed.event_id, t."id" AS transaction_id
  FROM typed
  JOIN "transactions" AS t
    ON t."account_id" = typed."account_id"
   AND t."amount_cents" = typed."amount_cents"
   AND (t."occurred_at" AT TIME ZONE 'Europe/Rome')::date = typed."on"
   AND t."origin" = 'manual' AND t."type" = 'transfer'
  ORDER BY typed.event_id, t."created_at"
), relinked AS (
  UPDATE "investment_events" AS e SET "leg_transaction_id" = legs.transaction_id
  FROM legs WHERE e."id" = legs.event_id
  RETURNING legs.transaction_id
)
UPDATE "transactions" AS t SET "origin" = 'investments', "updated_at" = now()
FROM relinked WHERE t."id" = relinked.transaction_id;

-- Expect the number of legs the migration moved.
SELECT count(*) AS legs FROM "investment_events" WHERE "leg_transaction_id" IS NOT NULL;

-- COMMIT;  -- after checking the count
