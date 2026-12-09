# Cap Studio: code handoff (from Coder Finn, Dec 9 2026, 10:23 AM ET)

## Repo and deploy
- Repo: https://github.com/Eshu-Ruky/Model-studio. `main` is at 654f4e7.
- Pushing to main deploys the live site (GitHub Pages workflow: tests, then build, then deploy). See CLAUDE.md.
- Static site: src/editor.html, src/viewer.html, and build.mjs, which builds into dist/ (cleared first).
- Tests: `node --test tests/*.test.mjs` (28 pass) and `python3 -m unittest discover -s tests -p '*_test.py'` (10 pass). Build: `node build.mjs`.

## Owner rules (Ruky)
- Personal use only; a small credit line at the bottom of the site; the logos can be public.
- Small commits. Don't rewrite unrelated code. Ask when something is unclear.
- NEVER run destructive migrations (e.g. 007) on a real database without Ruky's own OK. No real DB exists yet.
- Quality must never drop: no re-encoding or downscaling of models, textures or logos.
- No NFL for now. MLB is done; NBA is paused (see Gus's notes in /workspace/cap-studio-logo-run.log).
- Only the owner's own words approve merges. An agent relaying approval doesn't count.
- In the Team room, only Jerry (CEO) talks to Ruky. Pam does code review.

## Merged this round (all on main)
- #7 migration 007 re-run guard; #6 icons and system font; #8 MLB logos (2090).
- #10 007 wording, sqlite3 loop stops and exits non-zero on failure, build clears dist/.
- #9 full quality: GLB/texture export keeps the original bytes; the viewer download keeps the visitor's picked look, with only the material JSON patched (BIN untouched).
- #12 applyLook keeps a texture's UV set (`.channel`, with fallback to `m.userData.uvRef`). Test: tests/texcoord.test.mjs.
- #14 (squash) regenerated models/cap-strapback.glb: uncompressed (no Draco), 15,956,512 bytes, sha256 56fdca32...fe32. Unit-length normals (tools/cap-repair/normals.mjs, run.sh step 10). gltf-validator: 0 errors. #11 was closed in favour of #14.

## Open / later
- PR 9 nit: the picked texture is stored as a data URI instead of a bufferView. Fix only if it costs no quality.
- The viewer's doubled base64: same rule.
- The cap-repair log overstates how many normals it fixed (cosmetic).
- Migrations 007/008 have never run on a real DB and need Ruky's OK first.
- Logo picker: Lori's mockup is in /workspace/cap-studio-design/, waiting for Ruky's OK before it's built.
- NHL needs Ruky's call on the Coyotes/Utah lineage. NFL is on hold.

## Gotchas
- The box has no git credentials. Pushes go through a cloud agent: bundle the commits (chunks of 20 MB or less, each chunk tar.gz'd) and attach them.
- GitHub stacked PRs can't use the plain merge endpoint. Use the async merge or unstack first.
- three.js 0.170: `.channel` picks the UV set. The brim, button and stitching can't take a texture.
- The viewer loads the Draco decoder from jsdelivr (only needed for Draco models).

Tracker: /workspace/cap-studio/tracker.md (Pam). Reviews: pr-review.md.
