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
| `logos.image_hash` | sha256 of the stored file bytes. The file is saved once per hash. See "Reused images" below for how rows are written |
| `attribution` / `license_notes` | `Chris Creamer's SportsLogos.Net` / trademark + personal-use note |
| `created_at` | UTC, in SQLite `datetime('now')` format |

The extra data that has no column (site logo id, site category such as "Road Uniforms", the season label as shown, the image URL, file size, perceptual hash) goes in `data/seed/collector/logos-provenance.jsonl`, keyed by the same `id`/`image_path`/`image_hash`.

## Reused images (`--dedupe`)

The site often lists the same artwork for several seasons or identities (for example a jersey crest used 1961-64 by the Los Angeles Angels and 1965-70 by the California Angels). The collector **always saves the file once** and always keeps every listing in `collector/logos-provenance.jsonl` (`shares_image_with` marks reuse; `collector/shared-images.csv` lists the groups). The seed rows depend on the flag:

| Mode | `logos.json` rows | Loads into | Trade-off |
|---|---|---|---|
| `--dedupe keep-one` (default) | one per unique image. The season range is **widened** to the earliest start and latest end of every listing (`NULL` end if any listing is current) | the migrations **as merged** (`image_hash UNIQUE`) | season gaps inside the widened range read as "in use", and the row keeps the first listing's team identity and file name (e.g. `jersey-1961-1964-2.png` now covers 1961-1970) |
| `--dedupe per-season` | one per site listing. Reused rows share `image_path` and `image_hash` | only if `image_hash` is **not** UNIQUE (and not with a UNIQUE `image_path` such as the proposed `006`). `verify_seed.py` detects this and checks against that variant | exact seasons and identities, more rows |

Angels sample: **142 rows (keep-one) vs 152 rows (per-season)**, from 152 listings and 142 files. The 10 extra rows are 9 `jersey` + 1 `alternate`. Under keep-one, 7 rows had their range widened.

If UNIQUE is dropped later, a re-render from cache (`--dedupe per-season`, 0 network requests) is enough. The image files don't change.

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

`docs/database.md` picks **files in the repo** (the owner's decision). Measured on the Angels sample (4 identities, 142 files):

| Variant | Size | How |
|---|---|---|
| Originals (default) | **12.3 MB** (cap 4.65, jersey/uniform 4.15, primary 2.14, other 1.4) | `--league MLB` |
| Originals without jersey/uniform, event, anniversary | **7.4 MB** (about 60 %) | `--skip-type jersey --skip-type event --skip-type anniversary` |

Estimate for **all 30 MLB franchises** (not measured; franchises with longer histories, such as the oldest clubs, will be larger than the Angels): **about 300-600 MB with originals**, and about 180-360 MB without jersey/event/anniversary. All four leagues at originals would be roughly 1-2 GB.

Limits: GitHub Pages sites max 1 GB, GitHub recommends repos under 1 GB, and history keeps every version for good. `dist/` is committed and `build.mjs` copies `models/` into it. If the build is later changed to copy `assets/logos/` into `dist/` too, every image would be stored **twice** in the repo. Serving `assets/` from the Pages artifact without committing `dist/` avoids that. That is a build decision, not made here.

Options, from least to most change:

1. **Skip types** a cap maker doesn't need (`--skip-type`). Jersey is already skipped by default. Ruky's rule is full quality, so no compression or downsizing.
2. **Git LFS** for `assets/logos/`: keeps the clone small. Pages does not serve LFS objects, though, so the app would need another image host.
3. **Object storage + CDN (Cloudflare R2 recommended: no egress fees)**: upload the same `assets/logos/` tree and prefix `image_path` with a base URL in the app. Because `image_path` is a relative key, this needs no schema or data change.

Recommendation (at the time of the sample): decide which types to skip before the full MLB run. The full MLB run was later approved with original images and no jersey.

## Team-name identities (name + period)

One `teams` row per **name and period** within a franchise. A name that comes back later gets its own row, for example `los-angeles-angels-1961` (1961-1965) next to today's `los-angeles-angels` (2016-present). Implemented in `scripts/logo_collector/identities.py`:

- The "Primary Logos" history on the franchise page, in season order, gives the chain of names. A segment with a single name ends in the year the next segment starts, but only if a listing that names just that team reaches that year (so 1961-1965); otherwise it ends the year before.
- The league page gives the start of the current name ("Los Angeles Angels 2016 - Pres"). A primary logo labelled "Los Angeles Angels of Anaheim / Los Angeles Angels" is split there.
- Slugs: the current identity keeps `slugify(name)`. Earlier identities use `slugify(name)`, or `slugify(name)-{from year}` if that slug is taken.

Assigning a logo listing to an identity:

- If the card names the current team (alone or in an "A / B" group) and the logo is still in use ("Pres"), it goes to the current row.
- If the logo is still in use but the card names only historical names ("Anaheim Angels / Los Angeles Angels of Anaheim"), it goes to the latest of those.
- Otherwise it goes to the candidate identity in use when the logo was introduced.

**Clamping:** a listing filed under a historical identity never keeps an open end. Its `season_end` becomes that identity's `active_to`, and a finite end later than `active_to` is capped too. With `--dedupe keep-one`, widening across shared images happens afterwards, so a collapsed row filed under a historical identity can still end after that identity's last year if the same image was listed later under another name (for example `los-angeles-angels-1961/jersey-1961-1970.png`, reused by California Angels 1965-1970).

`--rebuild-seeds` re-derives the teams and logos seeds from the saved provenance and renames image files to match, with no network requests.

## Fixes after the paused full run (2026-12-09)

- **Season labels read as team names.** On franchise pages where the name never changed (Arizona Diamondbacks), the cards show only the season label, and the collector took it as the team name. That created bogus team folders like `mlb/1998-2006/`. Fixed: a single span that parses as a season label is treated as the label, and the team name comes from the page. `--rebuild-seeds` also re-reads cached team pages to repair names recorded by older runs.
- **Jersey dropped by default.** Identity periods still use the jersey/uniform listings from the cached team pages, so dropping jersey doesn't move name dates (Los Angeles Angels 1961 stays 1961-1965).

## Full MLB run (finished 2026-12-09 08:08 AM ET)

Scope approved by Ruky: the **30 current franchises** (no "Teams of the Past" clubs), **original image bytes** (no compression or resizing), and **no jersey/uniform logos**. The run made 4,145 network requests. It logged 20 read timeouts, and every one recovered on retry.

| Count | Value |
|---|---|
| Franchises (current `teams` rows) | 30 |
| Team identities (`teams` rows, name + period) | 42 |
| Site listings kept (provenance, no jersey) | 2,166 |
| Seed rows, `--dedupe keep-one` (one row per unique image) | **2,090** |
| Image files in `assets/logos/mlb/` | **2,090** (1,632 PNG, 452 GIF, 6 JPG) |
| Size of `assets/logos/mlb/` | **229.5 MB** (218.8 MiB) |
| Failures | 0 |

| Type | Seed rows (keep-one) | Listings (per-season) | Size |
|---|---|---|---|
| cap | 813 | 869 | 145.0 MB |
| event | 358 | 362 | 22.2 MB |
| alternate | 346 | 361 | 16.7 MB |
| primary | 237 | 238 | 27.1 MB |
| anniversary | 132 | 132 | 12.3 MB |
| wordmark | 119 | 119 | 3.2 MB |
| patch | 85 | 85 | 3.1 MB |
| **total** | **2,090** | **2,166** | **229.5 MB** |

Every `logos` seed row has `placement: null` (migration `008`), because the site doesn't say where a logo goes on a cap.

**Near-duplicates kept:** 708 pairs of different images that are visually almost the same (same franchise and type, dHash distance <= 2) are listed in `data/seed/collector/near-duplicates.json`. They involve 467 distinct images. All of them are kept, per Ruky's keep-one rule, which only removes byte-identical repeats.

**Site categories skipped (not mapped to a `logos.type`):** Arizona Diamondbacks (Game-Worn Cap Photos, Game-Worn Jersey Photos), Atlanta Braves (Game-Worn Cap Photos, Game-Worn Jersey Photos, Media Guides), Chicago Cubs (Pennants), Colorado Rockies (Helmets, Unused Uniforms), Detroit Tigers (Partial Logos), Houston Astros (Media Guides), Los Angeles Dodgers (Practice Caps, Unused Uniforms), Miami Marlins (Unused Uniforms), New York Mets (Mascot Logos), New York Yankees (Unused Uniforms), Philadelphia Phillies (Game-Worn Cap Photos, Game-Worn Jersey Photos), San Diego Padres (Unused Uniforms), St. Louis Cardinals (Mascot Logos), Tampa Bay Rays (Throwback Logos, Unused Uniforms), Toronto Blue Jays (Media Guides, Unused Uniforms). Jersey logos and uniforms were skipped for every team by the owner's decision. Most of these are photos or memorabilia, but **Throwback Logos** (Rays) and **Partial Logos** (Tigers) may contain logo artwork that isn't collected yet.

**Identity fix:** when a franchise's name came back after a different name in between (Cincinnati Reds 1890-1952, Redlegs/Reds 1953-1967, Reds 1968-present), listings labelled "Cincinnati Reds" from 1957-1967 were assigned to `cincinnati-reds-1890`. That gave 11 seed rows with an end year before their start year, such as `cap-1961-1952.png`. Fixed in `identities.py`: if the same-name candidate had already ended when the logo started, the logo goes to the identity of that franchise in use at its start. 14 listings moved to `cincinnati-redlegs-reds`, and no seed row has inverted seasons now.

## How the editor uses the seeds (logo catalog)

`node build.mjs` turns `data/seed/{leagues,teams,logos}.json` into `dist/data/logo-catalog.json` with `src/logo-catalog.mjs`. The seed files are never changed by it. What it does on top of the rows:

- **Kind** comes from the SportsLogos category at the end of `source_url`, because `logos.type` is coarse. `cap` holds two different things: `Cap-Logo` (the logo art, 392 rows) and `Cap-` (a drawing of a whole cap, 421 rows). `event` holds `Champion-Logo`, `Event-Logo`, `Special-Event-Logo` and `Playoffs-Logo`. `alternate` holds `Batting-Practice-Logo`, `Alt-on-Dark-Logo`, `Secondary-Logo` and `Throwback-Logo`.
- **Default spot on the cap:** front for primary, alternate, cap logo, batting practice and wordmark; side for anniversary, championship, event and memorial (`patch`). `logos.placement`, when set, wins.
- **Hidden:** the 421 full-cap drawings (`Cap-`) are reference pictures, not logos, so they are not offered.
- **Misfiled NBA rows (18):** rows with no `season_start` (`*-unknown-*` file names) were filed under a franchise's first name with that identity's end year. Examples: Milwaukee and St. Louis Hawks under `tri-cities-blackhawks`; San Diego Clippers under `buffalo-braves`; Cincinnati Royals and Kansas City(-Omaha) Kings under `rochester-royals`, typed `alternate` though their URL says `Primary-Logo`; Chicago Zephyrs and Baltimore, Capital and Washington Bullets under `chicago-packers`. The catalog takes the team name and year from `source_url` for these (NBA URLs name the season's end year, so 1 is subtracted; the offset is learned per league from the other rows). The seed rows themselves should be fixed in the collector: these franchises need team rows for those names.
