-- 008_logos_placement.sql
-- Additive. Do not run this file against a real or shared database
-- without the owner's OK.
--
-- Nothing in the schema models a cap design (no designs table, no
-- design_id on logos). placement is the logo's default spot on a cap:
--   front, side (the side patch), or back.
-- NULL means the logo has no default spot. Existing rows stay, with
-- placement NULL. This does not rebuild the table and does not delete
-- or rewrite other columns.
--
-- SQLite 3.45 has no ADD COLUMN IF NOT EXISTS. Apply this file once.
-- A second run of this file alone fails with "duplicate column name".
-- Re-running 007 after this file fails 007's precheck with
-- CHECK constraint failed: ok = 1 and does not rebuild logos, so
-- placement and its values stay. Do not re-run 007 once this column
-- exists unless that file's precheck and copy list both include it.
--
-- Postgres: the same statement works. No table rebuild.

ALTER TABLE logos ADD COLUMN placement TEXT
  CHECK (placement IN ('front', 'side', 'back'));
