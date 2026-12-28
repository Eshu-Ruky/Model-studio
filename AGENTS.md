# AGENTS.md — Cap Studio Routing Catalog

Cap Studio is a static client-side 3D custom hat workshop (`59FIFTY` Fitted & `Snapback`) with lossless binary GLB patching, real hat patterns, 3D thread-relief sports patches, and local project storage.

## Where Everything Lives

| Path | Role | Purpose |
|---|---|---|
| `SESSION.md` | State (Handoff) | Live session handoff — read on start, auto-updated on "time to clock out" |
| `ROADMAP.md` | Backlog (Tasks) | Tracked upcoming fixes, features, and completed items |
| `PRODUCT.md` | Factory (Truth) | Settled product scope, capabilities, and owner constraints |
| `design/CONTEXT.md` | Contract (UI + 3D) | Visual world, 6-screen concept layout spec, and 3D render realism rules |
| `design/tokens.css` | Factory (Tokens) | Neutral obsidian charcoal surfaces, condensed display type, `#c8ff00` lime |
| `src/landing.html` | Source (Landing) | "Engineer Your Crown" hero, 3D embroidered cap preview, 4-step workflow bar |
| `src/editor.html` | Source (App) | Unified 3-pane Cap Studio, inline Patch Studio, My Projects |
| `src/viewer.html` | Source (Export) | Standalone 360° interactive HTML preview template inlined by `build.mjs` |
| `src/vector/patch-editor.mjs` | Source (Embroidery) | Opens the shared Embroidery Studio (from the CLI repo's `editor/`) in a frame and takes designs for the cap |
| `src/vector/sew.mjs` | Source (Embroidery) | Machine files of a logo or name placed without opening the editor: Ink/Stitch sews its picture (`/api/render`) |
| `tools/shared-editor/` | Pipeline | Site profile, install (`dist/embroidery/`) and browser check of the shared Embroidery Studio; edit the editor in the CLI repo, never here |
| `src/logo-catalog.mjs` | Source (Data) | Builds `dist/data/logo-catalog.json` from `data/seed/*.json` |
| `tools/cap-fitted/build.mjs` | Generator | Procedural 59FIFTY high-crown GLB builder -> `models/cap-fitted.glb` |
| `tools/cap-repair/` | Pipeline | Scan repair pipeline -> `models/cap-strapback.glb` |
| `tests/` | Checks | Node (`*.test.mjs`) and Python (`*_test.py`) automated verification |

## Session Continuity ("Clock Out" Protocol)

- **Start of every session**: Read `SESSION.md` and `ROADMAP.md` first so you immediately know what was last shipped and what is queued next.
- **When the owner says "time to clock out" (or "clock out")**:
  1. Update `SESSION.md` with the current date, latest `main` commit hash, summary of what was shipped or changed in this session, current test counts, any uncommitted local work, and the open items from `ROADMAP.md`.
  2. Update `ROADMAP.md` to reflect any newly completed or added items.
  3. Ask the owner if they want to commit and push `SESSION.md` (and `ROADMAP.md`) to `main` so the next agent on GitHub has the latest state.

## Task Routing

- **UI, layout, or 3D shader/lighting work**: Read `PRODUCT.md` and `design/CONTEXT.md` first, edit `src/*.html` and `design/tokens.css`, then run `node build.mjs`.
- **59FIFTY geometry or stock fabric updates**: Edit `tools/cap-fitted/build.mjs`, regenerate `models/cap-fitted.glb`, and run `node --test tests/cap-fitted.test.mjs`.
- **Snapback scan pipeline**: Read `TRANSFER.md` and `HANDOFF.md` before touching `tools/cap-repair/`.
- **Logo catalog & seed data**: Read `HANDOFF.md` and `docs/logo-database-handoff.md`.

## Non-Negotiable Checks (Run Before Every Commit)

1. **Zero quality loss**: Never compress, downscale, re-encode, or convert to WebP any 3D model or logo asset.
2. **League & credit rules**: Keep NFL logos out of every PR (on hold). Keep `Logos: SportsLogos.net` as small footer credit only.
3. **Build & test gate**:
   - `node build.mjs`
   - `node --test tests/*.test.mjs`
   - `python3 -m unittest discover -s tests -p '*_test.py'`
4. **Deployment gate**: Pushing to `main` deploys GitHub Pages — always ask the owner before pushing unless explicitly pre-approved for that task.
