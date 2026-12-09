# Logo data: seed mapping, storage sizing, suggested additions

Adds to [`docs/database.md`](database.md) without repeating it. That doc and `migrations/001`-`005` are the schema of record. This page covers how the collector's output maps onto them, what the first sample tells us about storage, and small optional additions. The site map is in [`docs/scraper/site-structure.md`](scraper/site-structure.md).

## How the collector seed maps to the migrations

`scripts/logo_collector/` writes `data/seed/{leagues,teams,logos}.{json,csv}` with **exactly** the columns of `migrations/001`-`003`, and `verify_seed.py` loads them into an in-memory SQLite built from `migrations/` to prove it.

| Column | What the collector puts there |
|---|---|
| `leagues.id` | The ids `005_seed_leagues.sql` produces (NHL 1, NFL 2, MLB 3, NBA 4) |
| `teams.name` / `teams.city` | Nickname / place, split from the site's display name by a heuristic (`split_city_name`). Review edge cases such as "Los Angeles Angels of Anaheim" → city `Los Angeles`, name `Angels of Anaheim` |
| `teams.slug` | slug of the full display name, e.g. `california-angels` |
| `teams.current_team_id` | Earlier identities found on a franchise page point at the current team's row |
| `teams.active_from/to` | Teams listed on the league page: the listed range, with `active_from` pulled earlier if logos predate it. Earlier identities: derived from their logos' seasons (approximate) |
| `logos.season_start/end` | **Season start years**. The site's `1993/94` becomes 1993, `Pres` becomes NULL, and the file name says `present` |
| `logos.type` | One of the 8 CHECK values. The site's uniform drawings (home, road, alternate, practice, special-event) are stored as `jersey` |
| `logos.image_path` | `assets/logos/{league}/{team-slug}/{type}-{start}-{end or present}[-n].{ext}`. A `-2`, `-3` suffix appears when a team has several logos of one type and range |
| `logos.image_hash` | sha256 of the file bytes. A byte-identical image reused for a later season is kept once (first range wins). The skipped listing is logged in `collector/events.jsonl` as `duplicate` |
| `attribution` / `license_notes` | `Chris Creamer's SportsLogos.Net` / trademark + personal-use note |
| `created_at` | UTC, in SQLite `datetime('now')` format |

The extra data that has no column (site logo id, site category such as "Road Uniforms", the season label as shown, the image URL, file size, perceptual hash) goes in `data/seed/collector/logos-provenance.jsonl`, keyed by the same `id`/`image_path`/`image_hash`.

## Suggested optional additions (additive, for the migration owner to decide)

```sql
-- Idempotent re-imports and keeping uniforms apart from jersey crests
ALTER TABLE logos ADD COLUMN source_logo_id  TEXT;   -- SportsLogos.Net logo id
ALTER TABLE logos ADD COLUMN source_category TEXT;   -- e.g. 'Road Uniforms', 'Memorial Logos'
CREATE UNIQUE INDEX IF NOT EXISTS idx_logos_source_logo_id ON logos (source_logo_id);
-- One file per row
CREATE UNIQUE INDEX IF NOT EXISTS idx_logos_image_path ON logos (image_path);

-- Postgres only: exact "current logo" lookups and season-overlap queries at scale
CREATE INDEX IF NOT EXISTS idx_logos_current ON logos (team_id, type) WHERE season_end IS NULL;
CREATE INDEX IF NOT EXISTS idx_logos_season_range ON logos
  USING gist (int4range(season_start, COALESCE(season_end, 9999), '[]'));
```

None of these are needed to load the current seed.

## Storage sizing from the first sample

`docs/database.md` picks **files in the repo** (the owner's decision). The first measured sample adds a size check:

| | Measured / estimated |
|---|---|
| One MLB franchise (Angels, 4 identities) | **142 images, about 13 MB** (75 GIF, 67 PNG) |
| Franchises in scope | 30 MLB + 32 NFL + 30 NBA + 32 NHL current, plus defunct clubs (33 NHL "Teams of the Past", and more in NFL/NBA) |
| Full run, rough | **about 125-160 franchise pages × 5-15 MB ≈ 1-2 GB** |
| Limits | GitHub Pages sites max 1 GB. GitHub recommends repos under 1 GB and warns at 50 MB per file |

So a full four-league run in the repo is likely to **exceed the Pages site limit and the recommended repo size**, and every later re-collection grows git history for good. Options, from least to most change:

1. **Keep the repo but limit what is collected**, for example only `primary`, `alternate`, `cap` and `patch`, or only current teams. Jersey and uniform drawings were about half of the sample (73 of 142).
2. **Git LFS** for `assets/logos/`: keeps the clone small. Pages does not serve LFS objects, though, so the app would need another image host.
3. **Object storage + CDN (Cloudflare R2 recommended: no egress fees)**: upload the same `assets/logos/` tree and prefix `image_path` with a base URL in the app. Because `image_path` is a relative key, this needs no schema or data change.

Recommendation: run MLB into the repo, measure, and switch to option 3 before NFL/NBA/NHL if MLB alone is over about 400 MB.
