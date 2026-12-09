# Cap Studio: database

Part 2 of the project. This doc covers:

1. [How data is stored today](#1-how-data-is-stored-today)
2. [Recommended schema for leagues, teams and logos](#2-recommended-schema)
3. [Where to keep the logo images](#3-image-storage-options)
4. [Indexes for common queries](#4-indexes-for-common-queries)
5. [Migration files and how to verify them](#5-migration-files)
6. [Risks and open questions](#6-risks-and-open-questions)

---

## 1. How data is stored today

**The app has no database.** There are no tables, no SQL files, no ORM, no migrations, and no
server. It is a static site made of:

| File | Role |
|---|---|
| `src/editor.html` | Editor: open a GLB, recolour/texture parts, save visitor choices, export |
| `src/viewer.html` | Template for the exported single-file 360° viewer |
| `build.mjs` | Inlines the viewer template into the editor → `dist/index.html`, copies `models/` |
| `models/cap-strapback.glb` | The only example model asset |
| `.github/workflows/pages.yml` | Builds and deploys `dist/` to GitHub Pages on every push to `main` |

### Where the user's work lives

| Data | Storage today |
|---|---|
| Model geometry and materials | A GLB loaded from the user's computer (drag/drop or file picker), held in memory in the browser tab |
| Built-in examples | The lamp (generated in code) and `models/cap-strapback.glb` (static file in the repo) |
| Part choices (colour, roughness, metalness, texture) | A JavaScript array `options` on each part, in memory only |
| Uploaded textures | Converted to data URLs (`canvas.toDataURL`) and kept in the in-memory `uploads` array and on the choices |
| Saved project | The exported `<name>-viewer.html`. The model is base64 inside the GLB field `glb` of a JSON block `<script type="application/json" id="studio-data">`. That JSON also holds `title`, `autoRotate`, `speed`, `bg`, `allowDownload` and `parts[]` (`mat`, `mats`, `label`, `options`). Re-opening that HTML in the editor restores the project. |
| Browser storage | None: no `localStorage`, `sessionStorage` or IndexedDB calls |
| Network / backend | None, apart from three.js loaded from cdn.jsdelivr.net |

**Consequence:** if the tab is closed without exporting, unsaved work is lost. Nothing is shared
between users or devices. Logos and team data have nowhere to live yet, which is what the schema
below is for.

---

## 2. Recommended schema

Three tables: `leagues` → `teams` → `logos`. The SQL targets **SQLite**. Notes for Postgres are in
each migration file and in [Postgres notes](#postgres-notes).

### Entity relationship

```
leagues 1 ──── * teams 1 ──── * logos
                  │
                  └── * teams   (historical rows point to the current franchise via current_team_id)
```

### `leagues`

| Column | Type | Rules |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY |
| `name` | TEXT | NOT NULL |
| `abbreviation` | TEXT | NOT NULL, UNIQUE, one of `NHL`, `NFL`, `MLB`, `NBA` (CHECK) |
| `created_at` | TEXT | NOT NULL, default now (UTC) |

### `teams`

One row per **franchise identity**: a city + nickname over a period. When a franchise moves or is
renamed, add a new row and point the old rows at the current one through `current_team_id`.

| Column | Type | Rules |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY |
| `league_id` | INTEGER | NOT NULL, FK → `leagues.id` ON DELETE RESTRICT |
| `name` | TEXT | NOT NULL (nickname, e.g. "Canadiens") |
| `city` | TEXT | nullable (some clubs have no city in the name) |
| `active_from` | INTEGER | nullable, first season year of this identity |
| `active_to` | INTEGER | nullable, last season year; NULL = still active |
| `current_team_id` | INTEGER | nullable, FK → `teams.id` (self). Points at the present-day franchise. NULL on a current team means "this row is current". |
| `slug` | TEXT | NOT NULL, lowercase `[a-z0-9-]`, used in file paths; UNIQUE per league |
| `created_at` | TEXT | NOT NULL, default now (UTC) |

`slug` is the one column added beyond the brief. The image path
`{league}/{team-slug}/{type}-{season_start}-{season_end}.{ext}` needs a stable slug, and deriving it
from `city` + `name` breaks on accents, punctuation and duplicates.

Example lineage (Quebec Nordiques → Colorado Avalanche):

| id | league | city | name | active_from | active_to | current_team_id |
|---|---|---|---|---|---|---|
| 10 | NHL | Quebec | Nordiques | 1979 | 1995 | 11 |
| 11 | NHL | Colorado | Avalanche | 1995 | NULL | NULL |

### `logos`

| Column | Type | Rules |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY |
| `team_id` | INTEGER | NOT NULL, FK → `teams.id` ON DELETE RESTRICT. `003` created this as CASCADE; `007` rebuilds the table. Deleting a team must not delete its logo rows. |
| `type` | TEXT | NOT NULL, one of `primary`, `alternate`, `wordmark`, `cap`, `jersey`, `patch`, `anniversary`, `event` (CHECK) |
| `season_start` | INTEGER | nullable, first season the logo was used (year the season begins) |
| `season_end` | INTEGER | nullable, last season; NULL = still in use |
| `image_path` | TEXT | NOT NULL, **repo-relative**, under `assets/logos/`, e.g. `assets/logos/nhl/colorado-avalanche/primary-1995-present.png`. Never absolute, no `..` (CHECK). The `assets/logos/` prefix is case-sensitive (`007`). |
| `width` | INTEGER | nullable, pixels |
| `height` | INTEGER | nullable, pixels |
| `file_format` | TEXT | nullable, lower-case: `png`, `svg`, `gif`, `jpg`, `webp` |
| `source_url` | TEXT | nullable, page the image came from |
| `attribution` | TEXT | nullable, credit line, e.g. "SportsLogos.net" |
| `license_notes` | TEXT | nullable, e.g. "Personal, non-commercial use only; trademark of the team/league" |
| `image_hash` | TEXT | NOT NULL, UNIQUE, content hash of the file (SHA-256 hex recommended) for deduplication. A repeated image stays one row. This unique constraint is kept; it is not replaced by a per-season key. |
| `created_at` | TEXT | NOT NULL, default now (UTC) |
| `placement` | TEXT | nullable, the logo's default spot on a cap: `front`, `side` (the side patch), or `back`. NULL means no default. There is no cap-design table, so this lives on `logos` rather than on a join. Added by `008` without rewriting existing rows. Re-running `007` after that fails its precheck (`CHECK constraint failed: ok = 1`) and leaves this column and its values in place. |

**Seasons are integers**: the year the season starts. The 2024-25 NHL season is `2024`. A logo used
for one season has `season_start = season_end`.

**"Current" logo**: `season_end IS NULL`. If the source gives an explicit end year for a logo that is
still in use, store NULL there, or compare with the current season in the query (see section 4).

### Image paths (`image_path`)

Owner decision: **logo images are committed to the public repo** under
`assets/logos/{league}/{team-slug}/{type}-{season_start}-{season_end}.{ext}`.
`image_path` is the path relative to the repo root and starts with `assets/logos/`,
for example `assets/logos/nhl/colorado-avalanche/primary-1995-present.png`.

Rules for `image_path`:

- Repo-relative, forward slashes, starts with `assets/logos/`, no leading `/`, no `..` segments, no drive letters.
- The `assets/logos/` prefix is case-sensitive (`GLOB` in `007`). `ASSETS/LOGOS/...` is rejected.
- `{league}` is the league abbreviation in lower case (`nhl`, `nfl`, `mlb`, `nba`).
- Open-ended logos (still in use, `season_end` NULL) use `present` in the file name.
- `assets/logos/` is **not** in `.gitignore`, so the images are committed with the repo.

---

## 3. Image storage options

| Option | Pros | Cons |
|---|---|---|
| **Files in the repo** (`assets/logos/...`) | Simple; versioned with the code; works with the static GitHub Pages site with no backend; the editor can load images by path | The repo is public, so the images are public; the repo and its Git history grow with every image; GitHub warns on files over 50 MB and recommends repos under 1 GB |
| **Database BLOBs** (image bytes in a column) | Metadata and image always together in one file | Makes the DB large; no CDN caching; a DB committed to the repo publishes the images anyway; needs a backend to serve them |
| **Object storage + CDN** (S3, Cloudflare R2, Supabase Storage) | Scales, fast worldwide delivery, keeps large binaries out of Git | Needs accounts, keys and bucket policies; extra moving parts; still public if the bucket or CDN is public |

### Recommendation

**Store the image files in the repo at `assets/logos/{league}/{team-slug}/{type}-{season_start}-{season_end}.{ext}`,
and keep only metadata plus the repo-relative `image_path` in the database.**

Reasons:

1. **Owner decision:** the logos are committed to the public repo at `assets/logos/...`.
2. **The app is static** (GitHub Pages, no backend), so files in the repo are the simplest thing it can load.
3. **Versioned together:** images, metadata and code move in the same commits.
4. **Deduplication** still works: hash each file (SHA-256) and rely on the UNIQUE `image_hash` column.

Database BLOBs add size with no benefit here. Object storage is worth another look only if the image
set grows to hundreds of MB or the logos ever need to be private.

> An earlier team decision said the logos would stay in a local folder outside the repo. The owner
> has since changed that, so this doc uses repo paths under `assets/logos/`.

## 4. Indexes for common queries

| Query | Suggested index | Why |
|---|---|---|
| Current logo for team X | `idx_logos_team_type_seasons (team_id, type, season_start, season_end)` | Seeks straight to the team (and type, e.g. `primary`), then filters on the season range |
| All logos for season Y | `idx_logos_season_start (season_start)` plus `idx_logos_season_end (season_end)` (optional) | Range scan on `season_start <= Y`; the end check is a cheap filter. A range condition on two columns can't use one composite index for both, so the start column matters most |
| All patches for league Z | `idx_teams_league_id (league_id)` on `teams`, and `idx_logos_type_team (type, team_id)` on `logos` | Find the league's teams, then join to logos filtered by `type = 'patch'` |
| Franchise history (all identities of a franchise) | `idx_teams_current_team_id (current_team_id)` | Follow `current_team_id` links |
| Dedupe by image | UNIQUE constraint on `logos.image_hash` (creates its own index) | Rejects duplicate files on insert |

The primary keys and the UNIQUE constraints (`leagues.abbreviation`, `teams (league_id, slug)`)
already have indexes.

### Example queries (SQLite)

```sql
-- Current primary logo for team X
SELECT l.*
FROM logos l
WHERE l.team_id = :team_id
  AND l.type = 'primary'
  AND l.season_end IS NULL
ORDER BY l.season_start DESC;

-- All logos used in season Y (e.g. 2024 = the 2024-25 season)
SELECT l.*, t.city, t.name
FROM logos l JOIN teams t ON t.id = l.team_id
WHERE l.season_start <= :season
  AND (l.season_end IS NULL OR l.season_end >= :season);

-- All patches for league Z (including historical identities of its franchises)
SELECT l.*, t.city, t.name
FROM logos l
JOIN teams t ON t.id = l.team_id
WHERE t.league_id = :league_id
  AND l.type = 'patch'
ORDER BY t.city, l.season_start;
```

Resolve the file for a row: `os.path.join(repo_root, row["image_path"])`.

---

## 5. Migration files

`001`–`006` are additive (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`,
`INSERT OR IGNORE`) and are safe to apply twice. `007` re-runs safely until `008` lands (it copies the rows again); `008` is one-shot.
`007_logos_team_delete_restrict.sql` is a table rebuild.
SQLite cannot change `ON DELETE` or replace a CHECK in place, so `007` copies
every listed column into a new `logos` table, then drops the old one, inside a
transaction. It keeps `image_hash` UNIQUE, switches `team_id` to ON DELETE
RESTRICT, and makes the `image_path` prefix check case-sensitive.

Before `PRAGMA foreign_keys = OFF`, `007` checks `pragma_table_info('logos')`.
If any column is outside the copy list, the file fails with
`CHECK constraint failed: ok = 1` and leaves the table as it was, including
that column and its values. `placement` from `008` is that column today.
Do not run `007` again after `008` unless both the precheck and the copy
list include every column that must be kept.

Do not run `007` without the owner's OK. Back up the database file first.
If a statement errors, stop and `ROLLBACK`, then `DROP TABLE IF EXISTS _m007_pre`,
and reset `PRAGMA foreign_keys = ON` in a `finally`. A failed precheck leaves
that temp table on the connection. A failed run also leaves foreign keys off
on that connection:
`PRAGMA foreign_keys = OFF` sits outside the transaction, and the matching
`ON` at the end does not run. The reset has to follow the `ROLLBACK`, because
SQLite ignores a `foreign_keys` change while a transaction is still open.

`008_logos_placement.sql` only adds `logos.placement`. It does not rebuild
the table. Do not run `008` without the owner's OK. Apply it once.
A second run fails with "duplicate column name".

| File | Contents |
|---|---|
| `migrations/001_create_leagues.sql` | `leagues` table |
| `migrations/002_create_teams.sql` | `teams` table, self-reference for franchise history |
| `migrations/003_create_logos.sql` | `logos` table, type CHECK, UNIQUE `image_hash` |
| `migrations/004_indexes.sql` | Indexes from section 4 |
| `migrations/005_seed_leagues.sql` | The four leagues: NHL, NFL, MLB, NBA |
| `migrations/006_integrity.sql` | UNIQUE index on `logos.image_path` |
| `migrations/007_logos_team_delete_restrict.sql` | Table rebuild: ON DELETE RESTRICT, case-sensitive `image_path`, `image_hash` stays UNIQUE. Aborts when `logos` has a column outside the copy list. |
| `migrations/008_logos_placement.sql` | Adds nullable `logos.placement` (`front`, `side`, `back`). One-shot. |

Apply them in order to a **local, throwaway** database. `001`–`006` may be
applied twice. Apply `007` then `008`; `007` may be re-run until `008` lands, `008` runs once.

```bash
python3 - <<'PY'
import sqlite3, glob
c = sqlite3.connect('/tmp/cap-studio-test.db')  # throwaway file, or ':memory:'
c.execute('PRAGMA foreign_keys = ON')
for f in sorted(glob.glob('migrations/0*.sql')):
    try:
        with open(f) as fh:
            c.executescript(fh.read())
    except Exception:
        c.rollback()
        c.execute('DROP TABLE IF EXISTS _m007_pre')
        raise
    finally:
        c.execute('PRAGMA foreign_keys = ON')
    print('applied', f)
PY
```

The sqlite3 CLI opens a new connection for each file, and `foreign_keys` is
per connection, so each file starts fresh. Loop over the files like this:

```bash
(
  for f in migrations/0*.sql; do
    sqlite3 -bail /tmp/cap-studio-test.db < "$f" || { echo "failed: $f" >&2; exit 1; }
  done
)
```

`-bail` stops a file at its first error, and `exit 1` in the parentheses stops at
the first file that fails, so a later migration never runs on top of a failed one
and the whole block exits non-zero. The parentheses keep `exit` from closing the
shell you typed it in.
On a connection you keep open, use the `ROLLBACK`, the `_m007_pre` drop, and the `finally` above.

**Do not run these against any real or shared database without asking first.**
**Back up the database file before `007`.**

### Postgres notes

- `INTEGER PRIMARY KEY` → `BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`.
- `TEXT` timestamps with `datetime('now')` → `TIMESTAMPTZ DEFAULT now()`.
- `INSERT OR IGNORE` → `INSERT ... ON CONFLICT DO NOTHING`.
- `PRAGMA foreign_keys` is not needed; Postgres always enforces FKs.
- `007`'s column precheck uses `pragma_table_info` and a temp table. On Postgres, skip the rebuild and use the `ALTER TABLE` statements in that file.
- Everything else (CHECK, UNIQUE, partial-free plain indexes) works unchanged.

---

## 6. Risks and open questions

- **Public repo.** The logos will be committed to the public repo, so anyone can see and download them.
  Logos and patches are league/team trademarks, and sportslogos.net's image-usage page limits use to
  personal, non-commercial reference. The owner says the project is for personal use.
- **Repo size.** A large set of images makes the repo and its Git history heavy.
- **Live site.** The Pages workflow builds with `node build.mjs`, which only copies `models/` into `dist/`.
  Logos in `assets/logos/` are in the repo but are not published on the live site unless the build is changed.
- **Season numbering.** Stored as the season's starting year. Confirm this matches the source's
  labels (e.g. "1995-96").
- **Multiple logos of one type per season.** Allowed: nothing stops two `alternate` logos from
  overlapping. If the app needs exactly one "current primary", add a partial unique index later.
- **`current_team_id` loops.** The schema blocks a row pointing at itself, but not longer cycles
  (A → B → A). Keep lineage shallow or check it when loading data.
- **The editor has no database hook yet.** This schema is standalone until someone builds a logo
  picker that reads it.
