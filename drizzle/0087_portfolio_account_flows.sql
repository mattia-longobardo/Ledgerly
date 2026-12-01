-- PERS-815: a manual portfolio's money in and out are its account's movements, not deposits and
-- withdrawals typed in Investments. The leg each typed one has in the account (PERS-651, origin
-- `investments`) becomes the account's own movement — a giroconto of origin `manual`, paired as it
-- was — and its deposit no longer names it: the deposit stays stored, and the book no longer reads it
-- (`isTypedFlow`). Same amounts on the same days, so the cash, the value, the net deposits and the
-- net worth do not change. A synced service's legs (its provider's deposits) stay as they are.
-- Recovery: docs/design/investments-account-flows-rollback.sql.
UPDATE "transactions" AS t
SET "origin" = 'manual', "updated_at" = now()
FROM "investment_events" AS e
JOIN "investment_accounts" AS a ON a."id" = e."investment_account_id"
WHERE e."leg_transaction_id" = t."id"
  AND a."provider" = 'portfolio'
  AND e."origin" = 'manual'
  AND t."origin" = 'investments'
  AND EXISTS (
    SELECT 1 FROM "investment_operations" AS o
    WHERE o."event_id" = e."id" AND o."leg" = 'main' AND o."kind" IN ('deposit', 'withdrawal')
  );--> statement-breakpoint
UPDATE "investment_events" AS e
SET "leg_transaction_id" = NULL
FROM "investment_accounts" AS a
WHERE a."id" = e."investment_account_id"
  AND a."provider" = 'portfolio'
  AND e."origin" = 'manual'
  AND e."leg_transaction_id" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "investment_operations" AS o
    WHERE o."event_id" = e."id" AND o."leg" = 'main' AND o."kind" IN ('deposit', 'withdrawal')
  );
