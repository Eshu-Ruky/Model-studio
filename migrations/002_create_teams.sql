-- 002_create_teams.sql
-- One row per franchise identity (city + nickname over a period).
-- Relocated/renamed franchises: older rows set current_team_id to the present-day row.
-- Target: SQLite. Additive: safe to re-run.

CREATE TABLE IF NOT EXISTS teams (
  id               INTEGER PRIMARY KEY,
  league_id        INTEGER NOT NULL REFERENCES leagues(id) ON DELETE RESTRICT,
  name             TEXT    NOT NULL,            -- nickname, e.g. 'Canadiens'
  city             TEXT,                        -- nullable
  active_from      INTEGER,                     -- first season year (season start year)
  active_to        INTEGER,                     -- last season year; NULL = still active
  current_team_id  INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  slug             TEXT    NOT NULL             -- used in image paths: {league}/{team-slug}/...
                   CHECK (slug <> '' AND slug NOT GLOB '*[^a-z0-9-]*'),
  created_at       TEXT    NOT NULL DEFAULT (datetime('now')),

  UNIQUE (league_id, slug),
  CHECK (active_from IS NULL OR active_to IS NULL OR active_to >= active_from),
  CHECK (current_team_id IS NULL OR current_team_id <> id)   -- no self-loop
);

-- Postgres notes:
--   INTEGER PRIMARY KEY  -> BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY
--   slug NOT GLOB '...'  -> slug ~ '^[a-z0-9-]+$'
