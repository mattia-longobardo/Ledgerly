-- Recovery of migration 0088_fund_account_flows (PERS-821), with the image before it running again:
-- each movement of a fund's account that a voluntary contribution of before the release follows is
-- its Investments leg again (origin `investments`, out of the account's balance). A contribution
-- made from a movement after the release (origin key `movement:`) has no leg in the image before:
-- it goes, its movement stays in the account. Then `rebuildDerivedBalances` of the funds' accounts
-- (the worker's `--link-investment-legs` of that image) removes the balance points of the movements.
-- Run in one transaction; check the counts before COMMIT (production, 02/12/2026: 11 legs, 0 made).
BEGIN;

UPDATE "transactions" AS t
SET "origin" = 'investments', "updated_at" = now()
FROM "fund_operations" AS o
WHERE o."leg_transaction_id" = t."id"
  AND o."classification" = 'voluntary'
  AND o."origin_key" NOT LIKE 'movement:%'
  AND t."origin" = 'manual';

DELETE FROM "fund_operations" WHERE "origin_key" LIKE 'movement:%';

-- Expect the legs the migration moved.
SELECT count(*) AS legs FROM "transactions" AS t
JOIN "fund_operations" AS o ON o."leg_transaction_id" = t."id"
WHERE t."origin" = 'investments';

-- COMMIT;  -- after checking the count
