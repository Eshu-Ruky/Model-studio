-- 003_create_logos.sql
-- Logo / patch metadata. The image files themselves are files in the repo under
-- assets/logos/{league}/{team-slug}/{type}-{season_start}-{season_end}.{ext}
-- image_path is repo-relative and starts with 'assets/logos/',
-- e.g. assets/logos/nhl/colorado-avalanche/primary-1995-present.png
-- Target: SQLite. Additive: safe to re-run.

CREATE TABLE IF NOT EXISTS logos (
  id             INTEGER PRIMARY KEY,
  team_id        INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  type           TEXT    NOT NULL
                 CHECK (type IN ('primary', 'alternate', 'wordmark', 'cap',
                                 'jersey', 'patch', 'anniversary', 'event')),
  season_start   INTEGER,                       -- season start year, e.g. 2024 = 2024-25
  season_end     INTEGER,                       -- NULL = still in use
  image_path     TEXT    NOT NULL,              -- repo-relative, under assets/logos/
  width          INTEGER,
  height         INTEGER,
  file_format    TEXT    CHECK (file_format IS NULL OR file_format IN ('png', 'svg', 'gif', 'jpg', 'jpeg', 'webp')),
  source_url     TEXT,
  attribution    TEXT,                          -- e.g. 'SportsLogos.net'
  license_notes  TEXT,                          -- e.g. 'Personal, non-commercial use only; trademark of the team/league'
  image_hash     TEXT    NOT NULL UNIQUE,       -- SHA-256 hex of the file, for deduplication
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),

  CHECK (season_start IS NULL OR season_end IS NULL OR season_end >= season_start),
  CHECK (width  IS NULL OR width  > 0),
  CHECK (height IS NULL OR height > 0),
  -- image_path must be repo-relative under assets/logos/: no leading '/', no '\', no '..' segments, no drive letter
  CHECK (image_path LIKE 'assets/logos/_%'
         AND substr(image_path, 1, 1) <> '/'
         AND instr(image_path, '\') = 0
         AND image_path <> '..'
         AND image_path NOT LIKE '../%'
         AND image_path NOT LIKE '%/../%'
         AND image_path NOT LIKE '%/..'
         AND image_path NOT GLOB '[A-Za-z]:*')
);

-- Postgres notes:
--   INTEGER PRIMARY KEY              -> BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY
--   TEXT DEFAULT (datetime('now'))   -> TIMESTAMPTZ DEFAULT now()
--   x NOT GLOB '[A-Za-z]:*'          -> x !~ '^[A-Za-z]:'
--   instr(x, '\')                    -> position('\' in x)
