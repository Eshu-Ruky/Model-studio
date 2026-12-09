# Recommended schema: leagues, teams, logos

Status: **recommendation only, with no migrations on this branch.** The migration files are on the `db-schema` branch (`migrations/001`–`005`, SQLite). This doc lines up with them, and [Differences from `db-schema`](#differences-from-the-db-schema-migrations) lists the small additions I suggest.
The collector in `scripts/logo_collector/` writes seed rows in this shape (`data/seed/logos.json`, `logos.csv`, `teams.json`, `leagues.json`).

## Conventions

- **Seasons are stored by their start year.** `2024` means the 2024 season (MLB/NFL) or the 2024-25 season (NHL/NBA). SportsLogos.Net shows split seasons as `1993/94`, and the collector stores that as `1993`.
- `season_end IS NULL` means the logo is **still in use** ("Pres" on the site). In file names that shows up as `present`.
- `image_path` is **repo-relative** and always starts with `assets/logos/`, for example
  `assets/logos/mlb/california-angels/primary-1986-1992.png`. Layout: `assets/logos/{league}/{team-slug}/{type}-{season_start}-{season_end|present}[-n].{ext}`. A `-2`, `-3` suffix tells apart two logos of the same type and seasons.
- One `teams` row per **name identity** (city + nickname over a period). For example, the Angels franchise has the rows `los-angeles-angels`, `california-angels`, `anaheim-angels` and `los-angeles-angels-of-anaheim`. Older rows point at the present-day row through `current_team_id`.

## Tables (Postgres DDL; SQLite equivalents are on `db-schema`)

```sql
-- Enum used by logos.type
CREATE TYPE logo_type AS ENUM
  ('primary','alternate','wordmark','cap','jersey','patch','anniversary','event');

CREATE TABLE leagues (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL,
  abbreviation  TEXT NOT NULL UNIQUE CHECK (abbreviation IN ('NHL','NFL','MLB','NBA')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE teams (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  league_id        BIGINT NOT NULL REFERENCES leagues(id) ON DELETE RESTRICT,
  name             TEXT NOT NULL,
  city             TEXT,
  slug             TEXT NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  active_from      SMALLINT,                   -- first season (start year)
  active_to        SMALLINT,                   -- last season; NULL = active
  current_team_id  BIGINT REFERENCES teams(id) ON DELETE SET NULL,
  source_team_id   TEXT,                       -- suggested: SportsLogos.Net team id, for re-syncs
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (league_id, slug),
  CHECK (active_from IS NULL OR active_to IS NULL OR active_to >= active_from),
  CHECK (current_team_id IS NULL OR current_team_id <> id)
);

CREATE TABLE logos (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id          BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  type             logo_type NOT NULL,
  source_category  TEXT,                       -- suggested: site category, e.g. 'Road Uniforms', 'Memorial Logos'
  season_start     SMALLINT,                   -- start year
  season_end       SMALLINT,                   -- NULL = still in use
  image_path       TEXT NOT NULL UNIQUE CHECK (image_path LIKE 'assets/logos/_%' AND image_path NOT LIKE '%..%'),
  width            INTEGER CHECK (width  IS NULL OR width  > 0),
  height           INTEGER CHECK (height IS NULL OR height > 0),
  file_format      TEXT CHECK (file_format IN ('png','svg','gif','jpg','jpeg','webp')),
  file_size        INTEGER,                    -- suggested: bytes
  image_hash       CHAR(64) NOT NULL UNIQUE,   -- sha256 hex of the file bytes (exact dedupe)
  perceptual_hash  TEXT,                       -- suggested: 64-bit dHash hex (near-duplicate review)
  source_url       TEXT,                       -- the logo's page on SportsLogos.Net
  source_logo_id   TEXT UNIQUE,                -- suggested: SportsLogos.Net logo id, for resumable re-imports
  attribution      TEXT,                       -- 'Chris Creamer''s SportsLogos.Net'
  license_notes    TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (season_start IS NULL OR season_end IS NULL OR season_end >= season_start)
);
```

Relationships: `leagues 1─* teams 1─* logos`, plus `teams.current_team_id → teams.id`, which links a renamed or relocated identity to today's team.

### Why these choices

- **The enum stays at the 8 requested values.** Full uniform drawings (home, road, dark, light, alternate, practice and special-event uniforms) are typed `jersey`, and `source_category` keeps the detail. If uniforms later need their own filter, `ALTER TYPE logo_type ADD VALUE 'uniform'` is additive. On SQLite you'd widen the CHECK.
- **`image_hash UNIQUE`** enforces exact deduplication in the database too. The collector already skips an image whose sha256 it has seen.
- **`source_logo_id UNIQUE`** makes seed loading idempotent (`INSERT ... ON CONFLICT (source_logo_id) DO UPDATE`), and lets the collector resume without depending on file names.
- **`image_path UNIQUE`** stops two rows from pointing at one file.

## Indexes for the common queries

```sql
-- 1. Current logo for team X:
--    SELECT * FROM logos WHERE team_id = $1 AND type = 'primary' AND season_end IS NULL
--    ORDER BY season_start DESC LIMIT 1;
CREATE INDEX logos_team_type_season ON logos (team_id, type, season_start DESC, season_end);
-- Postgres-only, smaller and exact for "current": partial index
CREATE INDEX logos_current_by_team ON logos (team_id, type) WHERE season_end IS NULL;
-- "Current logo for a franchise" also follows the history:
--    SELECT l.* FROM logos l JOIN teams t ON t.id = l.team_id
--    WHERE (t.id = $1 OR t.current_team_id = $1) AND l.type = 'primary'
--    ORDER BY (l.season_end IS NULL) DESC, l.season_start DESC LIMIT 1;
CREATE INDEX teams_current_team_id ON teams (current_team_id);

-- 2. All logos for season Y:
--    SELECT * FROM logos WHERE season_start <= $1 AND (season_end IS NULL OR season_end >= $1);
CREATE INDEX logos_season_start ON logos (season_start);
CREATE INDEX logos_season_end   ON logos (season_end);
-- Postgres-only alternative that handles the range overlap properly at scale:
CREATE INDEX logos_season_range ON logos
  USING gist (int4range(season_start, COALESCE(season_end, 9999), '[]'));
--    ... WHERE int4range(season_start, COALESCE(season_end, 9999), '[]') @> $1::int

-- 3. All patches for league Z:
--    SELECT l.* FROM logos l JOIN teams t ON t.id = l.team_id
--    JOIN leagues g ON g.id = t.league_id
--    WHERE g.abbreviation = $1 AND l.type = 'patch';
CREATE INDEX teams_league_id  ON teams (league_id);
CREATE INDEX logos_type_team  ON logos (type, team_id);
```

These match `db-schema/migrations/004_indexes.sql`, except for the partial index and the GiST range index (Postgres only). Expect roughly 15-25k logo rows across the four leagues, so the plain B-tree indexes are enough. Add the range index only if season queries show up in a profile.

## Image storage options

| | DB blobs (`bytea`/BLOB) | Git repo + GitHub Pages (chosen for now) | Object storage + CDN (R2 / S3+CloudFront / Supabase Storage) |
|---|---|---|---|
| Serving | via the API, no CDN caching by default, slow | static files on the Pages CDN | CDN edge, cache headers, image transforms (R2/Supabase) |
| Cost | DB storage is the priciest per GB, and backups get bloated | free | R2: about $0.015/GB-month, no egress fees. S3 adds egress. Supabase includes 1 GB on free, 100 GB on Pro |
| Size limits | fine technically, but it hurts the DB | **GitHub warns at 50 MB per file and recommends repos under 1 GB; Pages sites are limited to 1 GB** | effectively none |
| Works with the static app today | no (no backend) | **yes** | yes (public bucket URL) |
| Dedup / integrity | in-DB hash | sha256 in the seed + `image_hash UNIQUE` | same |
| Migration later | hard | easy: upload the same tree to a bucket and swap the base URL | n/a |

**Recommendation:** use what the owner chose, which is **files in the repo under `assets/logos/`, served by GitHub Pages**. The DB stores only metadata and the repo-relative `image_path`, never blobs. Since `image_path` is a relative key, moving to **Cloudflare R2 behind its CDN** later just means uploading `assets/logos/` and setting a base URL in the app, with no data migration. Reasons to plan for that move:

1. **Size.** The one-team MLB sample came to the size reported in the PR (see the sample-run section of `scripts/logo_collector/README.md`). Multiplied across about 130 franchises in four leagues, the full set is likely to approach or go past Pages' 1 GB site limit and GitHub's 1 GB recommended repo size. Every later re-run that changes images also grows the git history for good.
2. **No blobs in the DB.** They bloat backups, can't be cached by a CDN, and the app has no backend to stream them anyway.
3. **R2 over S3** because R2 charges no egress fees, and a logo browser is mostly reads. Supabase Storage is a good choice too if Supabase becomes the backend.

Note: `build.mjs` currently copies only `models/` into `dist/`. Serving `assets/logos/` on Pages needs a one-line copy step in the build. That's left to the UI/build owners.

## Differences from the `db-schema` migrations

Checked against `/workspace/Model-studio-db` on branch `db-schema` (`0af1303`):

| Topic | `db-schema` | This recommendation / the collector seed |
|---|---|---|
| Season convention | start year, `NULL` end = current | same (the collector converts `1993/94` → 1993) |
| `logos.type` values | 8 values | same. Uniforms are mapped to `jersey` |
| `image_path` | repo-relative `assets/logos/...` with CHECK | same format, and the collector writes it that way |
| `image_hash` | `TEXT NOT NULL UNIQUE` | same |
| `image_path UNIQUE` | not unique | **suggest adding UNIQUE** |
| `logos.source_logo_id` | missing | **suggest adding** (`TEXT UNIQUE`) for idempotent re-imports |
| `logos.source_category`, `perceptual_hash`, `file_size` | missing | **suggest adding** (nullable). Without them those seed fields are simply dropped on load |
| `teams.source_team_id` | missing | suggest adding (nullable) |
| `teams.name` | nickname only, e.g. `'Canadiens'`, with `city` separate | the seed has the **full display name** (`California Angels`) and `city = NULL`. Splitting city from nickname needs a manual table, because names like `Los Angeles Angels of Anaheim` don't split cleanly |
| `attribution` example | `'SportsLogos.net'` | `Chris Creamer's SportsLogos.Net` (the site's requested credit) |
| `file_format` | `png, svg, gif, jpg, jpeg, webp` | the collector writes lowercase Pillow formats (`png`, `gif`, `jpeg`), all allowed |
| `logos.season_start` | nullable | same |
