# SESSION.md — Cap Studio Live Handoff

> Auto-updated whenever the owner says **"time to clock out"** (see `AGENTS.md`). Read this file + `ROADMAP.md` at the start of every session to pick up seamlessly where the last session ended.

**Last updated**: 2026-12-24
**Latest deployed commit on `main`**: current `HEAD` (includes 360° spin off by default, wireframe removal, 2-colour Border Thread & lettering presets, batch All .DST, and Production Tech-Pack)
**Test baseline**: 116 Node tests (`node --test tests/*.test.mjs`) + 11 Python tests (`python3 -m unittest discover -s tests -p '*_test.py'`) — all passing.

## Recently Shipped on `main`

- `09e0573` & `2a93acd` — Redesigned homepage (`src/landing.html` with Z-stack View Transition and DORFic × AWP Asiimov wallpaper) and applied the DORFic × AWP Asiimov theme across Custom Studio, Patch Studio, Embroidery Studio, My Projects, and the 360° HTML viewer.
- `aa76868` & `4dc0b92` — Redesigned all rail, silhouette (`59FIFTY` / `Snapback`), workflow, and part-selector icons as **Concept 01 CAD Blueprint Schematics** traced directly from projected 3D meshes of `models/59fifty/cap-fitted.glb` and `models/cap-strapback.glb`.
- `92da68c` — Added physical multi-shell **3D Puff** embroidery relief (default on all patches), Custom Name / Monogram builder with 11 curated OFL fonts + variable thickness (`src/editor.html`, `src/vector/studio.mjs`), and the Cloud Run-ready hosted `cli-anything-inkstitch` API service (`services/inkstitch-api/`).
- `1026cbe` — Fixed `DecalGeometry.clone()` `TypeError` in `liftDecalGeo` (`src/editor.html`) and `liftHeroDecal` (`src/landing.html`) by copying into `new THREE.BufferGeometry().copy(baseGeo)` with normalized normals, restoring all 3D cap patches and the homepage hero 3D cap; refined 3D Puff normal shading to eliminate white-thread moiré stippling.
- `82d6f59` — Added one-click `.DST`, `.PES`, `.EXP`, and `.JEF` machine embroidery file export directly inside the main **Export** tab (`src/editor.html`) using Ink/Stitch verified bytes when available or client-side tracing/digitizing automatically.
- **2026-12-24 Polish & Production Export**:
  - Started 360° Spin / Turntable **OFF by default** (`controls.autoRotate = false`, `#auto` unchecked, unified `#hudSpin` / `#pillSpin` / `#psSpinBtn`).
  - Removed `Wire` (`#hudWire`) wireframe mesh inspection toggle and `W` hotkey (`src/editor.html`, `tests/studio-ui.test.mjs`).
  - Upgraded Custom Name / Monogram builder with **2-colour satin Border Thread** (`#nameOutlineOn`, `#nameOutlineColor`) and **Varsity Front / Back Arch / Side Script** quick presets + automatic camera framing to the target slot.
  - Added **Export All Slots (.DST)** multi-slot batch export and standalone printable **Production Tech-Pack (.HTML)** (3D cap snapshot, fabric BOM, patch dimensions, stitch counts, Madeira thread codes) inside the Export tab.

## Next Up (Open in `ROADMAP.md`)

1. **Hybrid Vectorization (Option 1 — all teams' current logos as sidecar SVGs + live VTracer in Cloud Run)** — Wire sidecar `svg` support into `logo-catalog.mjs` / `editor.html` / `studio.mjs`, pre-convert all active MLB/NBA/NHL teams' current logos to sidecar SVGs (keeping lossless PNGs untouched), and add `vtracer` to `services/inkstitch-api/` for on-demand vectorization of historical logos & user uploads.
2. **Deploy hosted Ink/Stitch CLI backend to Google Cloud Run + custom domain** — Deploy `services/inkstitch-api/` to Cloud Run, attach custom domain, and bake the live API URL into `src/vector/studio.mjs` so `⚡ Ink/Stitch` renders out-of-the-box with zero manual server URL setup.

## Next Session Startup

Confirm you've read `SESSION.md` and `ROADMAP.md`, then ask the owner whether to start Option 1 Hybrid Vectorization or deploy `services/inkstitch-api/` to Google Cloud Run (or whatever they want to work on next).
