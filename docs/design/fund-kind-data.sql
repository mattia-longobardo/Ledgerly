-- Fund kind (owner, 2026-12-12): Fideuram is an accumulation plan and counts in the net worth; Cometa
-- is a pension fund and leaves it. Run once in production, after migration 0093, with the owner's OK.
-- Forward:
BEGIN;
UPDATE funds SET kind = 'accumulation_plan' WHERE id = '01a219c7-0ef9-7fc7-8fe7-d85657cfe969'; -- Fideuram
UPDATE accounts SET in_net_worth = false WHERE id = '01a219c7-105d-786b-b9ae-2a8563f3d2c9';  -- Cometa
COMMIT;
-- Rollback (the column stays: the previous image ignores it):
-- UPDATE funds SET kind = 'pension' WHERE id = '01a219c7-0ef9-7fc7-8fe7-d85657cfe969';
-- UPDATE accounts SET in_net_worth = true WHERE id = '01a219c7-105d-786b-b9ae-2a8563f3d2c9';
