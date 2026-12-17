# Cap Studio: Handoff for the next agent
Updated 2026-12-09 10:23 AM ET by Pam (Project Manager). Read this first, then tracker.md.

## What it is
Cap Studio is a custom hat maker web app with 3D models (GLB/Draco), deployed on GitHub Pages.
- Repo (public): https://github.com/Eshu-Ruky/Model-studio. Merging to `main` deploys the live site.
- Owner: Ruky. Only Ruky's own words count as approval.

## Ruky's rules (must follow)
1. Quality first: never compress, downscale, re-encode or convert to WebP any image or model. Block any change that lowers quality.
2. Merging to main needs Ruky's OK. Test thoroughly before merging.
3. No destructive DB migrations without Ruky's explicit OK.
4. Logos come from sportslogos.net (personal use, approved). Credit them in small text in the site footer only; no ToS pages needed. Logos are committed to the public repo.
5. Duplicate logos and patches are deleted, keeping one copy (UNIQUE image_hash).
6. League scrape: current clubs only, no jerseys, original quality, deduped by hash, polite rate limit, one branch per league. Run one sample team per league and show Ruky before a full run unless he waives it.
7. NFL is ON HOLD until Ruky says otherwise. Keep NFL logos out of every PR.
8. Keep the repo under ~900 MB (GitHub Pages limit is 1 GB). Regenerate models only when they truly change, to avoid history bloat.

## Current state (main after PRs 9 and 14)
- Merged: PRs 3 (styling), 4, 5 (fixes + migration files 006–008), 6 (icons, system font), 7 (007 pre-check), 8 (MLB 30 clubs, 2090 logos), 10 (doc/build nits), 12 (texCoord/moiré fix), 9 (full-quality export/download keeping the visitor's pick, merge commit c87d7c4), 14 (normals-fixed full-quality cap model, squash 654f4e7). PR 11 closed.
- Per Finn: Node 28 pass, Python 10 pass, build OK on main. Re-verify with `node build.mjs`, the Node tests, `python -m unittest` in tests/, and `verify_seed.py` (expect 4 leagues, 42 teams, 2090 logos before NBA).
- Repo ~242 MB before NBA, ~294 MB with it.
- Logo path: `assets/logos/{league}/{team-slug}/{type}-{start}-{end}.{ext}`.

## In flight / paused
- NBA: collected and waiting to merge. 30 franchises, 53 team names, 803 logos (51.7 MB, original quality, 0 failures). verify_seed: 95 teams, 2,893 logos (MLB + NBA). Open call for Ruky: whether to include the NBA 'Throwback Logos' section (skipped).
- NHL: not started. Needs Ruky's call on the Coyotes/Utah lineage.
- NFL: on hold (only a Raiders sample exists, not bundled).
- Logo picker: Lori's mockup is in /workspace/cap-studio-design/ (not in the repo), waiting for Ruky's OK before it's built.
- Migration 007 (table rebuild, ON DELETE RESTRICT) + 008 (logos.placement): files are on main, but they have NOT been run on any real database, and no real DB has been located yet. Ruky must explicitly OK it. Back up first, then run 007 → 008 → verify_seed.py. 007 refuses to re-run once 008 has added placement; see migrations/README.md.

## Known follow-ups (later, only if no quality cost)
- Viewer export stores images twice as base64 (worst case ~73.5 MB with a 4096px upload).
- PR 9 stores the picked texture as a data URI instead of a bufferView.
- src/editor.html:85 still loads Google Fonts.
- Older paths still re-encode: sample lamp/.gltf export, 512px sample swatches, GIF/WebP uploads to PNG (GIF keeps the first frame only).
- Brim, button and stitching have no UV set 0, so they can't show uploaded textures.
- cap-repair log overstates the count of "normalised" normals (cosmetic).
- Team delete = RESTRICT (Jerry's call; Ruky can overrule).
- Quick Recolour → Embroidery Studio: recoloured patches (`Solid` / `Swap`) currently open with original colours in Embroidery Studio because `slotColorMap` returns a `THREE.DataTexture` instead of a `<canvas>` (tracked in `ROADMAP.md`).
- Embroidery Studio patch switching: add a Front / Side / Back placed-patch switcher inside Embroidery Studio so users can switch between cap patches without closing Embroidery Studio (tracked in `ROADMAP.md`).

## Team (bots in the "Team" group chat)
- Jerry (CEO): Ruky's single point of contact; does merges with Ruky's OK.
- Finn (coder): PRs and code fixes.
- Gus (data): scraping, DB, seed.
- Lori (design): visuals, icons, mockups.
- Pam (PM): tracker, reviews every PR read-only before merge, and routes fixes to each owner.

## Files on the shared box
- /workspace/cap-studio/tracker.md: full dated decision log (newest at bottom).
- /workspace/cap-studio/pr-review.md: review rounds 2–7 with file:line findings.
- /workspace/cap-studio/code-review.md, review-patches/, review-tools/ (007-precheck.sql).
- /workspace/cap-studio/repo, pr-wt/, r4–r7/: review checkouts (scratch; safe to delete).
- /workspace/cap-studio-nba, /workspace/cap-studio-logo-run.log (Gus), /workspace/cap-studio-design/ (Lori).
- Note: gh CLI is not authenticated on the box; the public GitHub API is rate-limited.

## Waiting on Ruky
1. OK to merge NBA once it's reviewed.
2. Go on NHL, plus the Coyotes/Utah decision.
3. Whether NFL comes back.
4. Logo picker mockup approval.
5. Migration 007/008 on a real DB (and where that DB is).

## More detail
- [Code handoff](docs/code-handoff.md)
- [Design handoff](docs/design-handoff.md)
- [Logo database handoff](docs/logo-database-handoff.md)

Paths under /workspace/ refer to the team's shared work computer and may not exist for a new agent.
