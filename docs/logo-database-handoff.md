# Cap Studio logo database: handoff (from Gus, Dec 9 2026)

Repo: https://github.com/Eshu-Ruky/Model-studio. Source site: sportslogos.net. This is personal use, so the only credit needed is small footer text on the site.

## Rules from Ruky (keep these)
- Current franchises only, plus their past names. No defunct clubs and no jersey logos.
- Original images at full quality. No resizing, WebP, or recompression, ever.
- Dedupe with `--dedupe keep-one`, keyed on sha256. `image_hash` stays UNIQUE. dHash near-duplicates are logged but kept.
- Leave widened end years uncapped.
- Scrape politely:
  - 2–3 s random delay between requests.
  - User-Agent `CapStudioLogoCollector/1.0 (personal research)`.
  - Use the cache and keep runs resumable.
  - Obey robots.txt.
- One branch per league. Never push to main. Only Ruky (or Jerry with Ruky's OK) merges.
- No destructive migrations or data deletion without Ruky's OK.
- Watch repo size, because GitHub Pages has a 1 GB limit. Flag it to Jerry before going past about 900 MB.

## Code and data
- Collector: `scripts/logo_collector/collector.py`.
  - Flags: `--league`, `--team`, `--dedupe`, `--skip-type`, `--rebuild-seeds`, `--cache-dir`.
  - `identities.py` splits teams into identities by name and period.
- Seeds: `data/seed/{leagues,teams,logos}.{json,csv}`. `placement` is null on logo rows.
- Images: `assets/logos/{league}/{team-slug}/{type}-{start}-{end|present}[-n].{ext}`.
- Check: `verify_seed.py`. Finn owns it, so don't edit it. It loads the seeds into a throwaway SQLite built from the migrations.
- Notes: `docs/scraper/site-structure.md`, `docs/logo-data-notes.md`.
- Shared HTTP cache: `/workspace/cap-studio-mlb/local-cache/logo-collector`.
- Run logs: `/workspace/cap-studio-logo-run.log`, `/workspace/cap-studio-nba-run.log`, `/workspace/cap-studio-nfl-run.log`.

## Status per league
- **MLB:** DONE and merged to main (PR 8).
  - 30 clubs, 42 identities, 2,090 images, 229.5 MB, 0 failures.
  - By type: cap 813, event 358, alternate 346, primary 237, anniversary 132, wordmark 119, patch 85.
- **NBA:** being finalized when this note was written.
  - Branch `gus/nba-full-run`, worktree `/workspace/cap-studio-nba`, based on main 1d33c2e.
  - Before the final run: 29 of 30 teams collected, Wizards partway, ~803 images, ~52 MB, 0 failures.
  - If it isn't committed yet, resume with:
    `cd /workspace/cap-studio-nba && python3 scripts/logo_collector/collector.py --league NBA --dedupe keep-one --cache-dir /workspace/cap-studio-mlb/local-cache/logo-collector`
  - Then run `verify_seed.py` and check that file count equals row count and the sha256 hashes match.
  - Commit, then write a bundle and patches to `/workspace/cap-studio-patches/gus-nba-full-run/`.
  - Someone with GitHub access pushes it and opens a DRAFT PR. The box has no GitHub login.
  - Main has moved (now has PRs 9, 10, 12, 14), so rebase onto origin/main before the PR.
  - Expected repo size with NBA added: ~294 MB.
- **NFL:** ON HOLD by Ruky.
  - Only the Raiders sample exists, on `gus/nfl-full-run` in `/workspace/cap-studio-nfl` (tip 3b7bb20).
  - Don't bundle, push, or delete it.
- **NHL:** NOT STARTED.
  - Structure notes are in `/workspace/gus-samples/nhl-notes.md`.
  - It needs handling for predecessor pages (Nordiques, Whalers, North Stars, Flames, Thrashers, Scouts/Rockies).
  - The Sharks page needs a parsing fix.
  - Ruky must decide the Coyotes/Utah lineage.
  - Run one sample team first, then the full run.

## Open questions for Ruky
- Whether to also collect the Rays throwback and Tigers partial-logo sections for MLB. These were skipped, and they may hold real logo art.
- Nobody has reviewed the Cincinnati identity fix (commit 6923f6d in MLB).
- Coyotes/Utah lineage, for NHL.
- When NFL and NHL should run.
