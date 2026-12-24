-- 900_delete_test_rows.sql
-- One-off cleanup: delete the junk rows from desk testing.
--
-- 1. Replace BOTH occurrences of  YYYY-MM-DD HH:MM:SS  below with the moment the
--    real installation started, in India time (keep the +05:30).
--    Example: 2026-12-20 18:30:00+05:30
--    Until you do, the script fails harmlessly with "invalid input syntax".
-- 2. Run step 1 alone first (select it, then Run) and check the numbers.
-- 3. Then run step 2. It deletes and shows what it deleted. This CANNOT be undone.
--
-- The SQL Editor runs as the database owner, so RLS does not block the delete.

-- Step 1: preview what would be deleted, and what would remain.
select
  count(*) filter (where created_at <  timestamptz 'YYYY-MM-DD HH:MM:SS+05:30') as rows_to_delete,
  count(*) filter (where created_at >= timestamptz 'YYYY-MM-DD HH:MM:SS+05:30') as rows_to_keep,
  min(created_at) as oldest_row,
  max(created_at) as newest_row
from public.readings;

-- Step 2: delete.
with deleted as (
  delete from public.readings
  where created_at < timestamptz 'YYYY-MM-DD HH:MM:SS+05:30'
  returning created_at
)
select count(*) as deleted_rows, min(created_at) as from_ts, max(created_at) as to_ts
from deleted;
