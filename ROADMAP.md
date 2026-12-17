# Cap Studio — Roadmap

Tracked fixes and upcoming improvements for Cap Studio.

## Bugs & Follow-ups

- [ ] **Carry quick-recoloured patch colours into Embroidery Studio**: When a placed logo is recoloured in Cap Studio (`Solid` or `Swap` mode) and sent to Embroidery Studio via **Send to Embroidery Studio →** / **Embroid**, Embroidery Studio currently loads the original un-recoloured logo image.
  - **Root cause**: `slotColorMap(slot, entry)` in `src/editor.html` returns a `THREE.DataTexture` (whose `.image` is `{ data, width, height }`, not an HTML `<canvas>`), so `getRecoloredLogoUrl(slot)` falls back to `picks[s].src`.
  - **Fix**: In `getRecoloredLogoUrl(slot)`, call `recolorPixels(entry.rgba, entry.alpha, ...)` directly (using `entry.w × entry.h`), paint the resulting RGBA `Uint8ClampedArray` onto an offscreen `<canvas>` via `putImageData` (respecting `entry.alpha` transparency), and pass `canvas.toDataURL('image/png')` into `openVector(...)`.
- [ ] **Switch between placed patches inside Embroidery Studio**: Currently you cannot switch between your cap's placed Front / Side / Back patches (or swap to another patch) while inside Embroidery Studio without closing it first.
  - **Fix**: Add a Front / Side / Back patch switcher (and quick patch picker trigger) in the Embroidery Studio top bar (`src/vector/studio.mjs`), wired to `getCapSlotLogoUrl(slot)` in `src/editor.html` so changing slots loads that slot's placed (and quick-recoloured) patch and updates the target `Apply to Cap` slot automatically.
- [x] **Replace unnecessary Step 4 ("Under-Visor Color") with "4. Save & Export"**: Updated `#workflowBar` in `src/editor.html` and `src/landing.html` so Step 4 routes directly to Save & Export.
