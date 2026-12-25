# SESSION.md — Cap Studio Live Handoff

> Auto-updated whenever the owner says **"time to clock out"** (see `AGENTS.md`). Read this file + `ROADMAP.md` at the start of every session to pick up seamlessly where the last session ended.

**Last updated**: 2026-12-25
**Latest deployed commit on `main`**: `6c52e47` (plus local uncommitted Option 1 Hybrid Vectorization ready to commit & push)
**Test baseline**: 118 Node tests (`node --test tests/*.test.mjs`) + 13 Python tests (`python3 -m unittest discover -s tests -p '*_test.py'`) — all passing.

## Recently Shipped on `main`

- `09e0573` & `2a93acd` — Redesigned homepage (`src/landing.html` with Z-stack View Transition and DORFic × AWP Asiimov wallpaper) and applied the DORFic × AWP Asiimov theme across Custom Studio, Patch Studio, Embroidery Studio, My Projects, and the 360° HTML viewer.
- `aa76868` & `4dc0b92` — Redesigned all rail, silhouette (`59FIFTY` / `Snapback`), workflow, and part-selector icons as **Concept 01 CAD Blueprint Schematics** traced directly from projected 3D meshes of `models/59fifty/cap-fitted.glb` and `models/cap-strapback.glb`.
- `92da68c` & `1026cbe` — Added physical multi-shell **3D Puff** embroidery relief (default on all patches), Custom Name / Monogram builder with 11 curated OFL fonts + variable thickness, and the Cloud Run-ready hosted `cli-anything-inkstitch` API service (`services/inkstitch-api/`); fixed `DecalGeometry.clone()` crash via `new THREE.BufferGeometry().copy(baseGeo)`.
- `82d6f59` & `818eebf` — Added one-click `.DST`/`.PES`/`.EXP`/`.JEF` machine export, multi-slot `All .DST` batch export, standalone printable **Production Tech-Pack (.HTML)**, 2-colour Border Thread & lettering presets, 360° Spin OFF by default, and removed wireframe inspection.
- `24d10b4` & `6c52e47` — Upgraded 3D Puff embroidery to a 2D Chamfer/EDT tapered-dome 10-shell stack + **Photographic 3D Realism Tier 1** (multi-panel studio softbox PMREM `buildStudioSoftboxEnv`, native GGX `anisotropyMap` silk thread sheen, and `EffectComposer` + `GTAOPass` real-time Crevice AO with `#pAo` toggle).
- **Local ready to commit — Hybrid Vectorization (Option 1)**:
  - Pre-converted all 92 active MLB/NBA/NHL franchises' current primary & cap logos to **184 crisp Bezier sidecar SVGs** under `assets/logos-svg/` (1.83 MB total; original lossless PNG/GIF files in `assets/logos/` 100% untouched).
  - Wired `sidecarSvgPath` + `l.svg` into `src/logo-catalog.mjs`, `build.mjs`, `src/vector/studio.mjs` (upgraded `parseSvgToLayers` + `splitSvgSubpaths` for compound holes + `loadSvgUrl` + `#vsVtraceBtn`), and `src/editor.html` (`SVG` tile badges, `getCapSlotPatch`, `openVector`, and direct SVG-backed `.DST`/`.PES`/`.EXP`/`.JEF` export).
  - Added Rust `vtracer` + `app/vectorizer.py` + `POST /api/vectorize` + automatic PNG pre-vectorization in `services/inkstitch-api/`.

## Next Up (Open in `ROADMAP.md`)

1. **Real Stitch-Rendered Logo Textures (Tier 2 — `.DST` → PBR thread maps)** — Bake individual-thread albedo, normal, and height maps directly onto the 3D puff dome from vectorized `.DST` stitch plans.
2. **Deploy hosted Ink/Stitch CLI backend to Google Cloud Run + custom domain** — Deploy `services/inkstitch-api/` (now including fast Rust `vtracer`) to Cloud Run, attach custom domain, and bake the live API URL into `src/vector/studio.mjs` so `⚡ Ink/Stitch` and `⚡ VTracer SVG` work out-of-the-box.

## Next Session Startup

Confirm you've read `SESSION.md` and `ROADMAP.md`, then ask the owner whether to start **Tier 2 Real Stitch-Rendered Logo Textures** or **deploy `services/inkstitch-api/` to Google Cloud Run** (or whatever they want to work on next).
