-- PERS-821: a pension fund's voluntary contributions are the movements into its account, not
-- contributions typed in Funds. The leg each one has there (PERS-651, origin `investments`) becomes
-- the account's own movement — a giroconto of origin `manual`, paired as it was — and the
-- contribution keeps naming it (`leg_transaction_id`): the movement it now follows. Same amounts on
-- the same days; no contribution is rewritten. A contribution from the payslip has no leg.
-- Recovery: docs/design/fund-account-flows-rollback.sql.
UPDATE "transactions" AS t
SET "origin" = 'manual', "updated_at" = now()
FROM "fund_operations" AS o
WHERE o."leg_transaction_id" = t."id"
  AND o."classification" = 'voluntary'
  AND t."origin" = 'investments';
