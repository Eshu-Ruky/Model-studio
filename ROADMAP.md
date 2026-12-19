# Cap Studio — Roadmap

Tracked fixes and upcoming improvements for Cap Studio.

## Upcoming

- [ ] **360° spin off by default until selected**: Start the 3D cap stationary on load (`controls.autoRotate = false`, `#auto` unchecked, `#pillSpin` & `#hudSpin` `aria-pressed="false"`) and only spin when the user explicitly toggles **360° Spin** / **Turntable** on (`src/editor.html`).
- [ ] **Remove wireframe mesh inspection**: Remove the `Wire` (`#hudWire`) wireframe overlay toggle and `W` hotkey from the 3D viewport HUD (`src/editor.html`) to keep the studio focused on hat makers rather than 3D-artist jargon (update `tests/studio-ui.test.mjs` accordingly).

## Completed

- [x] **Carry quick-recoloured patch colours into Embroidery Studio**: `getRecoloredLogoUrl(slot)` in `src/editor.html` now runs `recolorPixels(entry.rgba, entry.alpha, ...)`, applies `entry.alpha` transparency, paints onto a full-resolution offscreen `<canvas>` via `putImageData`, and passes the PNG data URL into Embroidery Studio.
- [x] **Switch between placed patches inside Embroidery Studio**: Added a `Front | Side | Back` placed-patch switcher (`#vsCapSlots` with lime indicators for occupied cap slots) in the Embroidery Studio top bar (`src/vector/studio.mjs`), wired to `getCapSlotPatch(slot)` and `getCapSlotsStatus()` in `src/editor.html` so switching loads that slot's quick-recoloured patch, syncs `Flat / 3D Puff`, and targets the right `Apply to Cap` slot.
- [x] **Replace unnecessary Step 4 ("Under-Visor Color") with "4. Save & Export"**: Updated `#workflowBar` in `src/editor.html` and `src/landing.html` so Step 4 routes directly to Save & Export.
