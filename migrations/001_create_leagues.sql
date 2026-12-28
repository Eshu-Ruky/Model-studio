-- 001_create_leagues.sql
-- Target: SQLite (Postgres notes at the bottom). Additive: safe to re-run.
-- Do not run against a real database without the owner's OK.

CREATE TABLE IF NOT EXISTS leagues (
  id            INTEGER PRIMARY KEY,
  name          TEXT    NOT NULL,
  abbreviation  TEXT    NOT NULL UNIQUE
                CHECK (abbreviation IN ('NHL', 'NFL', 'MLB', 'NBA', 'WWE')),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))   -- UTC
);

-- Postgres notes:
--   INTEGER PRIMARY KEY              -> BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY
--   TEXT DEFAULT (datetime('now'))   -> TIMESTAMPTZ DEFAULT now()
