# design/CONTEXT.md — Cap Studio Visual & 3D Realism Contract

One job: keep every Cap Studio screen (`src/landing.html`, `src/editor.html`, `src/viewer.html`) aligned with the owner's 6 concept mockups in typography, neutral dark studio chrome, menu ergonomics, and 3D render realism.

## Inputs

- Reference (every run): `../PRODUCT.md`
- Reference (every run): `tokens.css`
- Working (this run): `../src/landing.html`, `../src/editor.html`, `../src/viewer.html`, `../tools/cap-fitted/build.mjs`

Do NOT load: `data/seed/*.json` payloads or `tools/cap-repair/work/`.

## Visual & Menu Specification (From the 6 Concept Mockups)

1. **Palette & Atmosphere**:
   - Pure neutral obsidian/graphite surfaces (`#0c0d0f` ground, `#131417` card, `#1a1c20` control, `#23262c` active/hover) — no blue-tinted navy chrome.
   - Studio spotlight vignette behind the 3D cap (`radial-gradient` from `#282b32` center to `#0b0c0e` outer).
   - High-voltage chartreuse lime accent (`#c8ff00`) with dark ink (`#0b0c0e`).
2. **Typography & Brand Header**:
   - Bold condensed uppercase display voice (`Barlow Condensed` 700/800) for `CAP STUDIO`, `ENGINEER YOUR CROWN`, `CUSTOM STUDIO`, `PATCH STUDIO`, and `MY PROJECTS`.
   - Solid white baseball cap mark + `CAP STUDIO` wordmark in a crisp 56px dark top bar with working views only (`Home`, `Custom Studio`, `Patch Studio`, `My Projects`).
3. **3D Render & Embroidery Realism**:
   - Default 59FIFTY showcase colourway: Varsity Navy Wool crown (`#1d263b`) + Kelly Green visor, undervisor, and squatchee button (`#215740`).
   - Soft self-shadowing (`PCFSoftShadowMap`, 2048px shadow map) so the structured front buckram casts a realistic soft shadow onto the flat visor and turntable floor.
   - Tactile wool-twill normal grain + subtle cloth sheen on cap fabrics.
   - Procedural 3D raised satin/fill embroidery normal map on placed logos and patches (zero mutation to exported image bytes).
   - Architectural 360° protractor tick-mark ring + perspective double-ring turntable platter (`360° ROTATION`) + floating `3D PREVIEW`, live fabric readout, and `360° SPIN` pills.
4. **Screen Layouts**:
   - **Landing (`src/landing.html`)**: Split hero (`ENGINEER YOUR CROWN` left, live 3D embroidered cap + protractor dial right) + 4-step bottom workflow bar (`1. SELECT SHAPE`, `2. CHOOSE FABRIC`, `3. EMBROIDER ARTWORK`, `4. UNDER-VISOR COLOR`).
   - **Custom Studio (`src/editor.html`)**: Left-docked dark control card (`CAP STYLE` silhouette cards, `PART SELECTOR` tiles, woven twill `FABRIC & THREAD COLORS` squares with mill codes, Quick Colourways, recolourable Camo & Hat Patterns, sticky `SAVE DESIGN` / `EXPORT` footer) + expansive right 3D stage + 4-step bottom workflow bar.
   - **Patch Studio (`src/editor.html`)**: Full-workspace 2-column split view — left searchable square patch grid with instant `League`, `Team`, `Era`, `Years`, and `Kind` filters (lime border + top-right `✓` badge on selection) plus **Thread & Color Workbench** (detected regions + Matte/Metallic/Neon thread spools); right framed 3D preview card with `FRONT / SIDE / REAR` pills and full-width lime `APPLY TO CAP` CTA.
   - **My Projects (`src/editor.html`)**: 3-column studio gallery with `All Designs / 59FIFTY / Snapback` filter, search, sort, wide dark-spotlight 3D cap thumbnails, silhouette badge, relative timestamp, lime `Edit Project` CTA, and `⋯` actions menu.

## Outputs

- `../dist/index.html` and `../dist/studio.html` (via `node build.mjs`)

## Check

Run `node build.mjs && node --test tests/*.test.mjs && python3 -m unittest discover -s tests -p '*_test.py'` and visually verify all 4 screens at `1440x900` with zero console errors.
