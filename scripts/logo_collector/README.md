# Logo collector (SportsLogos.Net → assets/logos + seed files)

Collects team logos, caps, jerseys/uniforms and patches with their season ranges for MLB, NFL, NBA and NHL, for **personal research use** (approved by the owner). Credit: *Chris Creamer's SportsLogos.Net*. Team logos are trademarks of their teams and leagues.

## Setup

```bash
python3 -m pip install -r scripts/logo_collector/requirements.txt
```

## Usage

Run one league at a time, starting with MLB:

```bash
# list a league's teams (site id, slug, name, years)
python3 scripts/logo_collector/collector.py --league MLB --list-teams

# one team (sample run)
python3 scripts/logo_collector/collector.py --league MLB --team 6521        # or --team los-angeles-angels

# full league (only with the owner's OK)
python3 scripts/logo_collector/collector.py --league MLB
```

| Flag | Default | Meaning |
|---|---|---|
| `--league` | required | `MLB`, `NFL`, `NBA`, `NHL`. Repeatable, but one at a time is recommended |
| `--team` | all | site team id or slug. Repeatable |
| `--limit-teams` | 0 (all) | stop after N teams per league |
| `--output-root` | `assets/logos` | image root |
| `--seed-dir` | `data/seed` | seed files plus `collector/` state |
| `--image-path-prefix` | `assets/logos` | prefix written into `image_path` (repo-relative) |
| `--cache-dir` | `local-cache/logo-collector` (git-ignored) | HTTP cache + `collector.log` |
| `--min-delay` / `--max-delay` | 2.0 / 3.0 s | random pause before every network request (min 2.0 enforced) |
| `--dedupe` | `keep-one` | `keep-one`: one `logos` row per unique image with its season range widened (fits `image_hash UNIQUE`). `per-season`: one row per site listing, rows share the file. Files are saved once either way |
| `--include-type` | none | collect a type skipped by default (`jersey`) |
| `--skip-type` | none | skip a `logos.type`, repeatable (e.g. `--skip-type event`) |
| `--max-dimension` | 0 (keep originals) | downscale raster images whose longest side is over N px, stored as WebP |
| `--webp-quality` | 90 | WebP quality for `--max-dimension` |
| `--rebuild-seeds` | off | re-derive the seeds and rename files from the saved provenance, no network |
| `--retry-failed` | off | retry logos recorded as failed (also drops their cached responses) |

## Output

```
assets/logos/{league}/{team-slug}/{type}-{season_start}-{season_end|present}[-n].{ext}

data/seed/leagues.json|csv   columns exactly as migrations/001 (ids match 005_seed_leagues: NHL 1, NFL 2, MLB 3, NBA 4)
data/seed/teams.json|csv     columns exactly as migrations/002
data/seed/logos.json|csv     columns exactly as migrations/003; image_path is repo-relative (assets/logos/...)

data/seed/collector/logos-provenance.jsonl  rich per-image record (site logo id, site category, season label,
                                            image URL, file size, dHash...). This is the resume source.
data/seed/collector/teams-state.json        stable team ids, display names, site team ids
data/seed/collector/events.jsonl            saved / saved_shared_image / failed / robots_disallowed per site logo
data/seed/collector/shared-images.csv       listings that reuse the same image file (group, canonical id)
data/seed/collector/near-duplicates.json    same-franchise, same-type pairs with dHash distance <= 2 (kept; review only)
```

Check the seed against the migrations (in-memory SQLite only, never a real DB):

```bash
python3 scripts/logo_collector/verify_seed.py   # --seed-dir/--files-root for a seed written elsewhere
```

Conventions (same as `docs/database.md`): seasons are **start years** (`1993/94` → 1993), `season_end = null` means still in use, and the file name says `present`. `teams.name` is the nickname and `teams.city` the place, split by a heuristic (`split_city_name`) that should be reviewed. Earlier identities of a franchise get their own `teams` row with `current_team_id` pointing at today's team.

## How it behaves

- **Politeness:** one request at a time, a random 2-3 s gap, User-Agent `CapStudioLogoCollector/1.0 (personal research)`. Backs off on 429/5xx and honours `Retry-After`. robots.txt is fetched, parsed (wildcards included) and enforced.
- **Cache:** every response (pages and images) is stored under `--cache-dir/http/` keyed by URL, so nothing is fetched twice. Re-processing from cache costs no requests.
- **Resumable:** a logo already in `collector/logos-provenance.jsonl` or `collector/events.jsonl` is skipped, so an interrupted run just continues when restarted.
- **Dedupe:** files are deduplicated by sha256 of the bytes (saved once). Logo listings are never dropped; `--dedupe` decides how they become seed rows. Near duplicates by 64-bit dHash are only reported.
- **Cache:** only 200/404/410 responses are cached. 403 and other errors are not, so a later run retries them. 429/5xx back off (and honour `Retry-After`).
- **Coverage:** a franchise page includes all earlier names of the team, and NHL/NFL/NBA league pages also list "Teams of the Past". MLB's league page has no past-teams list (see `docs/scraper/site-structure.md`).

## Category → type mapping

See `CATEGORY_TYPES` in `collector.py`, `docs/scraper/site-structure.md` and `docs/logo-data-notes.md`. Uniform drawings are typed `jersey`, with the site category kept in `source_category`.

## Defaults for the full run (owner decisions)

- Only the current franchises listed on a league page are collected (no "Teams of the Past" clubs), plus every earlier name/identity shown on those franchise pages.
- `jersey` (jersey logos and uniform drawings) is **skipped by default**: not downloaded, and removed from the seeds and image folder by `--rebuild-seeds`. Use `--include-type jersey` to collect it.
- `--dedupe keep-one` (one seed row per unique image).
