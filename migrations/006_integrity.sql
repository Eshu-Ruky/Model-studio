-- 006_integrity.sql
-- Additive and safe to re-run. Run after 001-005.
-- Two logos must never point at the same file: the app serves images by image_path,
-- and a duplicate path means one row is silently wrong. (image_path had no UNIQUE.)
-- Fails if existing rows already share a path; fix those rows first.
CREATE UNIQUE INDEX IF NOT EXISTS ux_logos_image_path ON logos (image_path);

-- Postgres: same statement works unchanged.
