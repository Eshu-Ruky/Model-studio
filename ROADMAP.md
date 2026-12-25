# Cap Studio — Roadmap

Tracked fixes and upcoming improvements for Cap Studio.

## Upcoming

- [ ] **Real Stitch-Rendered Logo Textures (Tier 2 — `.DST` → PBR thread maps)**:
  - Pair vectorized logos & `.DST` stitch plans with real individual-thread rendering (inspired by `manthrax/dst-format` for Three.js and `davidmedeel/embroidery-render` for Python/Cloud Run) to bake crisp stitch albedo, normal, and height maps directly onto the 3D puff dome.
- [ ] **Deploy hosted Ink/Stitch CLI API to Google Cloud Run + custom domain**: Deploy `services/inkstitch-api/` to Google Cloud Run, configure custom domain, and set the live service URL as the default `DEFAULT_INKSTITCH_API` in `src/vector/studio.mjs` so `⚡ Ink/Stitch` works out-of-the-box for every visitor.

## Completed

- [x] **Hybrid Vectorization (Option 1 — all active MLB/NBA/NHL teams' current logos as sidecar SVGs + live Rust VTracer in Cloud Run)**: Pre-converted all 92 active MLB/NBA/NHL franchises' current primary & cap logos into 184 crisp Bezier sidecar SVGs under `assets/logos-svg/` (1.83 MB total, keeping all original lossless PNG/GIF assets in `assets/logos/` untouched), wired `l.svg` catalog discovery (`src/logo-catalog.mjs`, `build.mjs`), upgraded `parseSvgToLayers` with compound subpath hole preservation + direct SVG loading in Embroidery Studio (`src/vector/studio.mjs`) & main Export machine files (`src/editor.html`) + `SVG` tile badges, and added Rust `vtracer` + `POST /api/vectorize` + automatic PNG pre-vectorization to `services/inkstitch-api/`.
- [x] **Photographic 3D Realism Tier 1 (Studio Softbox PMREM + GGX Anisotropic Silk Thread Sheen + Real-Time GTAO Crevice AO)**: Replaced `RoomEnvironment` with a high-contrast multi-panel photographic studio softbox PMREM (`buildStudioSoftboxEnv`), added per-pixel directional `anisotropyMap` + GGX `anisotropy` onto `MeshPhysicalMaterial` embroidery shells, and wired `EffectComposer` + `GTAOPass` + `OutputPass` (with `#pAo` toggle in 3D Viewer Settings) for real-time crevice shadows around 3D puff stitches, crown seams, brim crease, button, and eyelets (`src/editor.html` + `src/landing.html`).
- [x] **360° spin off by default until selected**: Cap loads stationary (`controls.autoRotate = false`, `#auto` unchecked, `#pillSpin` / `#hudSpin` / `#psSpinBtn` `aria-pressed="false"`) and spins only when the user explicitly toggles **360° Spin** / **Turntable** (`src/editor.html`).
- [x] **Remove wireframe mesh inspection**: Removed `#hudWire`, `applyWireframe`, and the `W` hotkey from `src/editor.html` and updated `tests/studio-ui.test.mjs`.
- [x] **One-click Export tab machine files, batch All .DST & Production Tech-Pack**: Added `.DST`, `.PES`, `.EXP`, `.JEF` one-click downloads, multi-slot `All .DST` batch export, and printable standalone **Production Tech-Pack (.HTML)** (3D cap snapshot, fabric BOM, patch dimensions, stitch counts, Madeira thread table) inside the main Export panel (`src/editor.html`).
- [x] **Custom Name / Monogram builder with variable-thickness fonts, 2-colour Border Thread & quick presets**: Added 11 curated OFL embroidery fonts, variable weight + stroke boldness sliders, curve arch, contrasting 2-colour satin Border Thread, and `Varsity Front` / `Back Arch` / `Side Script` quick presets (`src/editor.html` + `src/vector/studio.mjs`).
- [x] **Physical raised 3D Puff relief on 3D cap models**: Defaulted patches to `3D Puff`, added multi-shell raised geometry (`liftDecalGeo` / `liftHeroDecal` using `new THREE.BufferGeometry().copy(baseGeo)`), grounded contact shadow, and silky satin normal shading (`src/editor.html` + `src/landing.html`).
- [x] **Hosted `cli-anything-inkstitch` API service**: Built Cloud Run-ready FastAPI + Ink/Stitch v3.3.0 + `Eshu-Ruky/cli-anything-inkstitch` + `puff_relief.py` + `fontTools` variable-weight font instancer in `services/inkstitch-api/` and wired Embroidery Studio (`⚡ Ink/Stitch`).
- [x] **DORFic × AWP Asiimov redesign & model-traced Concept 01 CAD icons**: Applied full DORFic × AWP Asiimov theme across homepage (`src/landing.html` with Z-stack View Transition), Custom Studio, Patch Studio, Embroidery Studio, My Projects, and 360° viewer, with 3D-model-traced CAD blueprint silhouette & part icons.
- [x] **Carry quick-recoloured patch colours into Embroidery Studio**: `getRecoloredLogoUrl(slot)` in `src/editor.html` bakes `recolorPixels` + `entry.alpha` onto an offscreen canvas before passing into Embroidery Studio.
- [x] **Switch between placed patches inside Embroidery Studio**: Added `Front | Side | Back` placed-patch switcher (`#vsCapSlots`) in `src/vector/studio.mjs`.
- [x] **Replace unnecessary Step 4 ("Under-Visor Color") with "4. Save & Export"**: Updated `#workflowBar` in `src/editor.html` and `src/landing.html`.
