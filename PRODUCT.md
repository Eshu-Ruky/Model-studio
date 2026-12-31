# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Custom hat enthusiasts and creators designing New Era-style stock caps in the browser — picking cap shapes, colourways, real hat fabrics/patterns (camo, corduroy, denim, paisley, plaid), and sports team logos/side patches, then saving designs and exporting high-res screenshots, 3D models, or 360° previews.

## Product Purpose

Cap Studio is a focused 3D custom hat workshop built around authentic New Era-style stock caps (`Snapback` and `59FIFTY` Fitted). Success means a normal person can immediately pick a hat silhouette, colour individual parts or apply curated colourways and real hat patterns, place and recolour front/side/back logos, save their projects locally, and export a high-res PNG, full-quality GLB, or standalone 360° interactive HTML preview without wading through 3D-artist jargon or B2B widget builders.

## Positioning

Unlike generic 3D model viewers or flat 2D hat mockup generators, Cap Studio pairs real-time 3D cap customization with an authentic sports logo/patch catalog, recolourable real hat patterns (including a dedicated Camo category), and lossless full-quality GLB/360° export — all running client-side in the browser with zero server dependency.

## Operating Context

- Static web app deployed via GitHub Pages from `main` (`node build.mjs` -> `dist/`).
- No npm runtime dependencies; Three.js `0.170.0` via `cdn.jsdelivr.net`.
- Works on both desktop workstations and mobile browsers.
- Users may bring reference/concept images and occasionally upload custom textures or custom GLBs (kept hidden behind progressive-disclosure toggles so the main studio stays clean).

## Capabilities and Constraints

- **Cap models only**: Remove the Table Lamp sample completely. Rename Strapback to **Snapback**. Rebuild the **59FIFTY** Fitted 3D model so crown height, structured front buckram, and flat visor proportions match a real 59FIFTY.
- **Universal stock hat material**: All hats use a consistent, authentic New Era stock wool/poly-twill material — no per-part roughness, metalness, or generic PBR finish sliders.
- **Icon-based Part Selector**: Visual part tiles with icons (Crown, Brim, Underbrim, Button, Eyelets, Sweatband, Snapback Strap, Stitching) plus a compact "Colour panels separately" toggle.
- **Removed clutter**: Remove "Visitor label", "Visitor choices for this part", and the "Scene" tab. Move lighting, auto-rotate, and backdrop controls into plain **"3D Viewer Settings"**. Hide **Upload custom texture** and **Open custom GLB** behind collapsed toggles/checkboxes (progressive disclosure everywhere).
- **Real hat patterns**: Dedicated **Camo** category (Realtree / woodland hunting camo, Traditional military camo, Tiger stripe — all colour-switchable), plus **Corduroy**, **Denim**, **Paisley / Bandana**, and **Plaid / Flannel**.
- **Expanded Quick Colourways**: Varsity Navy/Green, Offwhite & Burgundy, Olive Drab & Orange, Vintage Navy & Cream, Desert Sand & Teal, Black on Black, Bred, Two-Tone, All-White.
- **Logos & Patches**: Split-view Patch Studio for front/side/back placement, cutout masking, Solid/Swap logo recolouring, and season/year range filtering. Every pick goes straight onto the cap and shows the artwork with a progress bar while Ink/Stitch sews it in the background, then those stitches; the Embroidery Studio opens only when chosen. 3D puff only where the person chooses it.
- **My Projects**: Local browser-saved hat designs grid (save, name, reopen, delete).
- **Exports**: High-res PNG screenshot, full-quality `.glb` (lossless binary patching), and standalone 360° `.html` preview of the finished hat.
- **Top navigation**: Working views only (`Home`, `Custom Studio`, `Patch Studio`, `My Projects`) — no placeholder store/cart links.
- **Strict owner rules**:
  1. Full quality always — never compress, downscale, re-encode, or convert to WebP any model or logo image.
  2. Keep NFL logos out of every PR (on hold).
  3. Keep `Logos: SportsLogos.net` as small footer credit only.
  4. Run `node build.mjs` and all Node + Python tests before every commit/push.
  5. Keep repo size under ~900 MB (GitHub Pages 1 GB limit).

## Brand Commitments

- Brand name: **Cap Studio** (headline direction: "Engineer Your Crown").
- Always-on dark studio theme (`color-scheme: dark`, obsidian surfaces, electric lime accent `#c5f82a`), aligned with the owner's 6 Cap Studio concept mockups.

## Evidence on Hand

- Live repo: `Eshu-Ruky/Model-studio` (`src/landing.html`, `src/editor.html`, `src/viewer.html`, `src/vector/`, `src/logo-catalog.mjs`, `build.mjs`).
- Models: `models/cap-strapback.glb` (Snapback scan, repaired via `tools/cap-repair/run.sh`) and `models/59fifty/cap-fitted.glb` (Meshy PBR 59FIFTY fitted cap, split into 11 colorable parts via `tools/cap-fitted/split-meshy.mjs` with neutralized 4K fabric albedo).
- Seeded logo catalog: MLB + NBA + NHL logos under `assets/logos/` and `data/seed/` (4,252 logos across 167 teams; NFL kept out per hold rule).
- Vector & Stitch Studio: client-side raster-to-SVG tracer, full vector editor, embroidery stitch pattern engine (Tatami, Satin, Running, Cross-Stitch), and Tajima `.DST` binary exporter (`src/vector/`).
- Automated test suite: 101 Node tests (`tests/*.test.mjs`) + 11 Python tests (`tests/*_test.py`).
- No e-commerce backend or cloud user accounts yet — do not fabricate cart, checkout, or community features.

## Product Principles

1. **Hat workshop, not 3D software**: Use plain hat-maker language ("Snapback", "59FIFTY", "3D Viewer Settings") and remove 3D-artist jargon ("Scene", "Metalness", "Visitor label").
2. **Progressive disclosure everywhere**: Keep primary customizer controls effortless and spacious; tuck rare power-user tools (Upload Texture, Open GLB, 3D Viewer Settings) behind toggles or popovers.
3. **Real materials, real patterns**: Every fabric, colourway, and pattern (especially recolourable Camo, Corduroy, Denim, Paisley, Plaid) should look like a hat someone would actually wear.
4. **Zero quality compromise**: Never downscale, re-encode, or lossy-compress any 3D model or logo asset on import, edit, or export.
