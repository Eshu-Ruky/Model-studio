# Cap Studio — Roadmap

Tracked fixes and upcoming improvements for Cap Studio.

## Completed

- [x] **Carry quick-recoloured patch colours into Embroidery Studio**: `getRecoloredLogoUrl(slot)` in `src/editor.html` now runs `recolorPixels(entry.rgba, entry.alpha, ...)`, applies `entry.alpha` transparency, paints onto a full-resolution offscreen `<canvas>` via `putImageData`, and passes the PNG data URL into Embroidery Studio.
- [x] **Switch between placed patches inside Embroidery Studio**: Added a `Front | Side | Back` placed-patch switcher (`#vsCapSlots` with lime indicators for occupied cap slots) in the Embroidery Studio top bar (`src/vector/studio.mjs`), wired to `getCapSlotPatch(slot)` and `getCapSlotsStatus()` in `src/editor.html` so switching loads that slot's quick-recoloured patch, syncs `Flat / 3D Puff`, and targets the right `Apply to Cap` slot.
- [x] **Replace unnecessary Step 4 ("Under-Visor Color") with "4. Save & Export"**: Updated `#workflowBar` in `src/editor.html` and `src/landing.html` so Step 4 routes directly to Save & Export.
