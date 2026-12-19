# SESSION.md — Cap Studio Live Handoff

> Auto-updated whenever the owner says **"time to clock out"** (see `AGENTS.md`). Read this file + `ROADMAP.md` at the start of every session to pick up seamlessly where the last session ended.

**Last updated**: 2026-12-19
**Latest deployed commit on `main`**: `1e9db80` (GitHub Pages deploy succeeded)
**Test baseline**: 115 Node tests (`node --test tests/*.test.mjs`) + 11 Python tests (`python3 -m unittest discover -s tests -p '*_test.py'`) — all passing.

## Recently Shipped on `main`

- `4c618d1` — Upgraded embroidery vector tracer (`src/vector/tracer.mjs` at 384px, corner-preserving Chaikin smoothing, auto-digitized satin borders), 2× HiDPI Flat & 3D Puff stitch renderer (`src/vector/stitch.mjs`), 3D cap Flat vs. 3D Puff normal maps (`src/editor.html`), and mobile Embroidery Studio CSS.
- `5940e73` — Redesigned Cap Studio (`src/editor.html`) into a unified 3-pane workspace: far-left slim icon rail (`Cap`, `Patches`, `Embroid`, `Saved`) + Left Library (Cap & Fabrics + inline 4,252-logo Patch Studio) + Center live 3D cap stage + Right Contextual Inspector (auto-follows Cap Part or Active Patch, no redundant tabs). Renamed "Vector & Stitch Studio" to **Embroidery Studio** (`src/vector/studio.mjs`).
- `3fe0222` — Fixed `backgroundMask` in `src/editor.html` so tightly-cropped opaque-background logos (e.g., Atlanta Hawks 1972–1994) aren't erased along the edges; replaced Step 4 ("Under-Visor Color") with **4. Save & Export** in `src/editor.html` and `src/landing.html`; created `ROADMAP.md`.
- `1e9db80` — Upgraded `backgroundMask` to punch out small trapped white letter counters (e.g., `A/R/O/D` on Hartford Whalers) and defringe white halos on dark caps; fixed `getRecoloredLogoUrl(slot)` to bake `recolorPixels` onto an offscreen canvas so Quick Recolour (`Solid` / `Swap`) carries into Embroidery Studio; added a `Front | Side | Back` placed-patch switcher (`#vsCapSlots`) inside Embroidery Studio.

## Next Up (Open in `ROADMAP.md`)

1. **360° spin off by default until selected** — Start the 3D cap stationary on load (`controls.autoRotate = false`, `#auto` unchecked, `#pillSpin` & `#hudSpin` `aria-pressed="false"`) and only spin when the user toggles **360° Spin** / **Turntable** on (`src/editor.html`).
2. **Remove wireframe mesh inspection** — Remove the `Wire` (`#hudWire`) wireframe overlay toggle and `W` hotkey from the 3D viewport HUD (`src/editor.html`), and update `tests/studio-ui.test.mjs` accordingly.

## Next Session Startup

Confirm you've read `SESSION.md` and `ROADMAP.md`, then ask the owner whether to start implementing the open items above (or whatever they want to work on next).
