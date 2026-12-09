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
| `--seed-dir` | `data/seed` | `logos.json`, `logos.csv`, `teams.json`, `leagues.json`, logs of events |
| `--image-path-prefix` | `assets/logos` | prefix written into `image_path` (repo-relative) |
| `--cache-dir` | `local-cache/logo-collector` (git-ignored) | HTTP cache + `collector.log` |
| `--min-delay` / `--max-delay` | 2.0 / 3.0 s | random pause before every network request (min 2.0 enforced) |
| `--retry-failed` | off | retry logos recorded as failed |

## Output

```
assets/logos/{league}/{team-slug}/{type}-{season_start}-{season_end|present}[-n].{ext}
data/seed/logos.json | logos.csv      one row per saved image (logos-table shape)
data/seed/teams.json                  team identities, franchise links (current_team_slug)
data/seed/leagues.json
data/seed/logos.jsonl                 append-only record log (the resume source)
data/seed/collector-events.jsonl      saved / duplicate / failed / robots_disallowed per logo
data/seed/near-duplicates.json        pairs with dHash distance <= 4 (kept; review only)
```

Seed row fields: `source_logo_id, league, team_slug, team_name, franchise_slug, type, source_category, season_start, season_end, season_label, image_path, width, height, file_format, file_size, image_hash (sha256), perceptual_hash (dHash), source_url, image_url, attribution, license_notes, created_at`.

Seasons are **start years**, and `season_end = null` means the logo is still in use (see `docs/database/logo-schema.md`).

## How it behaves

- **Politeness:** one request at a time, a random 2-3 s gap, User-Agent `CapStudioLogoCollector/1.0 (personal research)`. Backs off on 429/5xx and honours `Retry-After`. robots.txt is fetched, parsed (wildcards included) and enforced.
- **Cache:** every response (pages and images) is stored under `--cache-dir/http/` keyed by URL, so nothing is fetched twice. Re-processing from cache costs no requests.
- **Resumable:** a logo already in `logos.jsonl` or `collector-events.jsonl` is skipped, so an interrupted run just continues when restarted.
- **Dedupe:** exact duplicates are found by sha256 of the bytes and skipped (logged as `duplicate`). Near duplicates by 64-bit dHash are only reported.
- **Coverage:** a franchise page includes all earlier names of the team, and NHL/NFL/NBA league pages also list "Teams of the Past". MLB's league page has no past-teams list (see `docs/scraper/site-structure.md`).

## Category → type mapping

See `CATEGORY_TYPES` in `collector.py` and `docs/scraper/site-structure.md`. Uniform drawings are typed `jersey`, with the site category kept in `source_category`.
