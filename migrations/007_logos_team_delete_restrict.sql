-- 007_logos_team_delete_restrict.sql
--
-- TABLE REBUILD. Do not run this file against a real or shared database
-- without the owner's OK. Back up the database file first.
--
-- SQLite cannot change a foreign key's ON DELETE action, or replace a CHECK,
-- without rebuilding the table. This migration:
--   1. Rebuilds logos so team_id is ON DELETE RESTRICT (003 was CASCADE).
--      Deleting a team must fail while logo rows still point at it.
--   2. Keeps image_hash NOT NULL UNIQUE. A repeated image stays one row.
--      This file does not drop that constraint and does not add
--      UNIQUE (team_id, type, season_start, image_hash).
--   3. Makes the image_path prefix check case-sensitive. 003 used
--      LIKE 'assets/logos/_%', and SQLite LIKE ignores case, so
--      ASSETS/LOGOS/x.png was accepted. The rebuilt table uses
--      GLOB 'assets/logos/?*'. The redundant image_path <> '..' term is
--      dropped; the prefix check already excludes it. The '..' segment
--      checks stay, because assets/logos/../x.png still matches the prefix.
--
-- Every listed column of every row is copied. Indexes from 004 and the
-- unique image_path index from 006 are recreated, because dropping the
-- table drops them.
--
-- Re-running a completed migration copies the rows again and keeps them
-- when every logos column is in the copy list. CHECK constraint failed: ok = 1
-- means logos has a column this rebuild would drop, such as placement from
-- 008, so 007 refused and changed nothing. The precheck runs before foreign
-- keys are turned off and before the table is rebuilt, so that column and
-- its values stay. Add the column to the precheck list and to the copy
-- list before re-running.
-- If any statement errors, stop and ROLLBACK. Do not continue. A CHECK
-- failure on the copy happens before the old table is dropped, so a
-- rollback leaves the original logos table in place.
--
-- Whatever runs this file must ROLLBACK on failure, then
-- DROP TABLE IF EXISTS _m007_pre, and reset PRAGMA foreign_keys = ON in
-- a finally. A failed precheck creates _m007_pre and never reaches the
-- DROP in this file, so that temp table stays on the connection until
-- the runner drops it. Drop it after the ROLLBACK: a DROP inside an open
-- transaction would be undone. A failed run also leaves foreign keys off
-- on that connection: PRAGMA foreign_keys = OFF sits outside the
-- transaction, and the matching ON at the end does not run when a later
-- statement errors. The foreign_keys reset has to follow the ROLLBACK.
-- SQLite ignores a foreign_keys change while a transaction is still open.
--
-- Postgres: no table rebuild. LIKE is already case-sensitive there.
--   ALTER TABLE logos DROP CONSTRAINT logos_team_id_fkey;
--   ALTER TABLE logos ADD CONSTRAINT logos_team_id_fkey
--     FOREIGN KEY (team_id) REFERENCES teams (id) ON DELETE RESTRICT;

-- Abort with CHECK constraint failed: ok = 1, changing nothing, when logos has a column outside the copy list.
CREATE TEMP TABLE _m007_pre (ok INTEGER CHECK (ok = 1));
INSERT INTO _m007_pre SELECT CASE WHEN EXISTS (SELECT 1 FROM pragma_table_info('logos') WHERE name NOT IN
  ('id','team_id','type','season_start','season_end','image_path','width','height','file_format','source_url','attribution','license_notes','image_hash','created_at')) THEN 0 ELSE 1 END;
DROP TABLE _m007_pre;

PRAGMA foreign_keys = OFF;

BEGIN TRANSACTION;

DROP TABLE IF EXISTS logos_new;

CREATE TABLE logos_new (
  id             INTEGER PRIMARY KEY,
  team_id        INTEGER NOT NULL REFERENCES teams(id) ON DELETE RESTRICT,
  type           TEXT    NOT NULL
                 CHECK (type IN ('primary', 'alternate', 'wordmark', 'cap',
                                 'jersey', 'patch', 'anniversary', 'event')),
  season_start   INTEGER,
  season_end     INTEGER,
  image_path     TEXT    NOT NULL,
  width          INTEGER,
  height         INTEGER,
  file_format    TEXT    CHECK (file_format IS NULL OR file_format IN ('png', 'svg', 'gif', 'jpg', 'jpeg', 'webp')),
  source_url     TEXT,
  attribution    TEXT,
  license_notes  TEXT,
  image_hash     TEXT    NOT NULL UNIQUE,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),

  CHECK (season_start IS NULL OR season_end IS NULL OR season_end >= season_start),
  CHECK (width  IS NULL OR width  > 0),
  CHECK (height IS NULL OR height > 0),
  CHECK (image_path GLOB 'assets/logos/?*'
         AND substr(image_path, 1, 1) <> '/'
         AND instr(image_path, '\') = 0
         AND image_path NOT LIKE '../%'
         AND image_path NOT LIKE '%/../%'
         AND image_path NOT LIKE '%/..'
         AND image_path NOT GLOB '[A-Za-z]:*')
);

INSERT INTO logos_new (
  id, team_id, type, season_start, season_end, image_path,
  width, height, file_format, source_url, attribution, license_notes,
  image_hash, created_at
)
SELECT
  id, team_id, type, season_start, season_end, image_path,
  width, height, file_format, source_url, attribution, license_notes,
  image_hash, created_at
FROM logos;

-- Stop before the drop when the copy did not keep every row.
-- RAISE(ROLLBACK) undoes this transaction, so logos is unchanged.
CREATE TEMP TABLE IF NOT EXISTS _m007_guard (n INTEGER);
DROP TRIGGER IF EXISTS _m007_guard_bi;
CREATE TEMP TRIGGER _m007_guard_bi
BEFORE INSERT ON _m007_guard
WHEN (SELECT COUNT(*) FROM logos) != (SELECT COUNT(*) FROM logos_new)
BEGIN
  SELECT RAISE(ROLLBACK, '007 aborted: copied row count does not match logos; original table not dropped');
END;
DELETE FROM _m007_guard;
INSERT INTO _m007_guard (n) VALUES (1);
-- Drop the guard before DROP TABLE. SQLite recompiles triggers that mention
-- logos, and that fails once the old table is gone.
DROP TRIGGER IF EXISTS _m007_guard_bi;

-- Index names are global. Drop the old ones so they can be created on
-- logos_new before the old table is dropped. Still inside the transaction.
DROP INDEX IF EXISTS ux_logos_image_path;
DROP INDEX IF EXISTS idx_logos_team_type_seasons;
DROP INDEX IF EXISTS idx_logos_season_start;
DROP INDEX IF EXISTS idx_logos_season_end;
DROP INDEX IF EXISTS idx_logos_type_team;

CREATE INDEX idx_logos_team_type_seasons
  ON logos_new (team_id, type, season_start, season_end);
CREATE INDEX idx_logos_season_start ON logos_new (season_start);
CREATE INDEX idx_logos_season_end ON logos_new (season_end);
CREATE INDEX idx_logos_type_team ON logos_new (type, team_id);
CREATE UNIQUE INDEX ux_logos_image_path ON logos_new (image_path);

DROP TABLE logos;
ALTER TABLE logos_new RENAME TO logos;

COMMIT;

PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS _m007_guard;
