# SESSION.md — Cap Studio Live Handoff

> Auto-updated whenever the owner says **"time to clock out"** (see `AGENTS.md`). Read this file + `ROADMAP.md` at the start of every session to pick up seamlessly where the last session ended.

**Last updated**: 2026-12-27
**Latest deployed commit on `main`**: `228e81e`
**Live URLs**:
- **Website (GitHub Pages)**: `https://voidhats.com` (`CNAME` in `dist/CNAME`, HTTPS certificate approved & enforced)
- **Hosted Ink/Stitch + VTracer API (Cloud Run)**: `https://api.voidhats.com` (fallback `https://cap-studio-inkstitch-v4uffzwtza-ue.a.run.app`, project `cap-model-519102`, region `us-east1`, `2Gi` RAM / `2` vCPU, scales to `0` when idle; `/health` verified `status: "ok"`, Ink/Stitch 3.3.0, Inkscape, Rust `vtracer: true`, 10 OFL fonts)
**Test baseline**: 125 Node tests (`node --test tests/*.test.mjs`) + 13 Python tests (`python3 -m unittest discover -s tests -p '*_test.py'`) — all passing.
**Uncommitted local work**: None.

## Recently Shipped on `main`

- `228e81e` — **Hosted Ink/Stitch CLI API on Google Cloud Run + Custom Domains (`voidhats.com` & `api.voidhats.com`)**:
  - Deployed `services/inkstitch-api/` to Google Cloud Run (`cap-studio-inkstitch` in `us-east1`, project `cap-model-519102`) with `services/inkstitch-api/.gcloudignore`, mapped `api.voidhats.com` with live TLS certificate (`https://api.voidhats.com/health` verified `ok`), and bound `voidhats.com` on GitHub Pages (`dist/CNAME` via `build.mjs`, HTTPS approved & enforced).
  - Set `DEFAULT_INKSTITCH_API = 'https://api.voidhats.com'` (with automatic `.run.app` fallback via `inkFetch`) in `src/vector/studio.mjs` so **⚡ Ink/Stitch** and **⚡ VTracer SVG** work out-of-the-box for every visitor (both live-tested: `/api/vectorize` 200 OK in ~0.2–0.4s, `/api/render` 200 OK returning 3D Puff PNG + `.dst`/`.svg`).
  - Fixed a parallel `dist/` test race between `tests/stitch-pbr.test.mjs` and `tests/build.test.mjs` for clean CI runs.
- `31684db` — **Tier 2: Real Stitch-Rendered Logo Textures (`.DST`/SVG → PBR thread maps)**:
  - Built zero-dependency client-side stitch-to-PBR generator `src/vector/stitch-pbr.mjs` (pure-JS Bezier SVG flattener with compound holes, smart satin-column vs. tatami-fill classification, analytical cylindrical thread rasterizer baking matched albedo, directional `normalFlat`/`normalPuff`, roughness, per-pixel GGX `anisotropyMap`, AO, needle-entry dimples, thread-overlap shadows, and EVA-foam 3D puff dome, plus direct `.DST` baking and ~2ms `recolorStitchBake` Quick Recolour preservation).
  - Wired into `src/editor.html` (progressive non-blocking upgrade onto 10-shell 3D Puff & Flat modes, `Real Stitch Textures: Fast / 512px / Ultra` toggle in 3D Viewer Settings, lossless GLB export untouched), `src/landing.html` hero 3D cap & showcase designs, and `src/vector/studio.mjs` live `stitchPlan` handoff on **Apply to Cap**.
  - Added 7 automated tests in `tests/stitch-pbr.test.mjs` and visually verified in headless Chromium (0 console errors).
- `3c07bdc` — **Hybrid Vectorization (Option 1)**: 184 crisp Bezier sidecar SVGs for all 92 active MLB/NBA/NHL franchises under `assets/logos-svg/`, compound hole support in `parseSvgToLayers`, `SVG` tile badges, and Rust `vtracer` + `POST /api/vectorize` in `services/inkstitch-api/`.
- `6c52e47` & `24d10b4` — **Photographic 3D Realism Tier 1**: Studio Softbox PMREM (`buildStudioSoftboxEnv`), GGX anisotropic silk thread sheen, real-time `GTAOPass` Crevice AO (`#pAo`), and 2D Chamfer/EDT tapered-dome 10-shell 3D Puff embroidery.
- `82d6f59` & `818eebf` — One-click `.DST`/`.PES`/`.EXP`/`.JEF` machine export, multi-slot `All .DST`, standalone printable Production Tech-Pack (`.HTML`), 2-colour Border Thread & lettering presets, 360° Spin OFF by default.

## Next Up (Open in `ROADMAP.md`)

1. **Real-time Ink/Stitch render progress overlay & progress bar** — Compact live overlay on **⚡ Ink/Stitch** showing real-time stage status updates, elapsed timer, and progress bar (SSE/streaming or job-status polling from `services/inkstitch-api/`, plus fixing `stats.stitches` fallback sum from `color_stops` and optional `4 vCPU` Cloud Run speedup).
2. **Web Worker off-thread Ultra (768px) stitch PBR baking** — Move `stitch-pbr.mjs` texture rasterization into a Web Worker so Ultra macro baking never blocks 60fps camera orbit/zoom.
3. **Metallic / Neon / Matte thread finish presets in Patch Studio** — Wire thread material finishes (metallic gold/silver specular sheen, neon, matte cotton) directly into `stitch-pbr.mjs` PBR roughness/metalness maps.
4. **Direct `.DST` / `.PES` drag-and-drop onto 3D cap** — Allow dropping a machine embroidery file straight onto the 3D crown to preview and position real stitches immediately.

## Next Session Startup

Confirm you've read `SESSION.md` and `ROADMAP.md`, note that `https://voidhats.com` and `https://api.voidhats.com` are both live with HTTPS, and ask the owner whether to start the **Real-time Ink/Stitch render progress overlay & progress bar** (#1 in `ROADMAP.md`) or another open item.
