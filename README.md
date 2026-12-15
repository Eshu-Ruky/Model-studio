# Model Studio

Recolor and texture GLB/glTF models in the browser, set up colour and material choices for visitors, and export a 360° rotating viewer for your website.

## Live editor
https://eshu-ruky.github.io/Model-studio/ (deployed by GitHub Actions on every push to `main`).

## Examples
Open an example from the **Example** menu in the studio, or link straight to it:
- https://eshu-ruky.github.io/Model-studio/ (landing page with live 3D Fitted Cap preview)
- https://eshu-ruky.github.io/Model-studio/#fitted (fitted cap, `models/59fifty/cap-fitted.glb`)
- https://eshu-ruky.github.io/Model-studio/#cap (strapback cap, `models/cap-strapback.glb`)
- https://eshu-ruky.github.io/Model-studio/#lamp (table lamp, built in)

## Files
- `dist/`: build output, not committed. Run `node build.mjs`, then open `dist/index.html` (landing page) or `dist/studio.html` (editor) from a web server. GitHub Pages publishes that build.
- `models/`: example models, copied into `dist/models/` by the build. `assets/logos/` is copied the same way when present.
- `src/landing.html`, `src/editor.html`, `src/viewer.html`, `src/vector/`: sources (including Vector & Stitch Studio). After editing them, run `node build.mjs`.
- `src/logo-catalog.mjs`: turns `data/seed/` (leagues, teams, logos) into `dist/data/logo-catalog.json` at build time.

## Logos, Patches & Vector Studio
Open a cap in Custom Studio, then open **Patch Studio** to place MLB, NBA, or NHL logos and side patches on the front, side, or back of the crown with cutout masking and thread recolouring. Placed decals are baked losslessly into screenshots, exported `.glb` models, and standalone 360° `.html` viewers. Open **Vector Studio** from the top bar to trace raster images into editable multi-color SVGs, configure embroidery stitch patterns (Tatami, Satin, Running, Cross-Stitch), export `.svg` / Tajima `.dst` / `.png`, or apply artwork directly to the 3D cap.

## Workflow
1. Open the editor and drop in a `.glb` (or `.gltf` with embedded data).
2. Click a part on the model (or in the Parts list). Change colour, roughness, metalness, or pick or upload a texture.
3. Press **Add current look** to make that look a visitor choice for the part. Repeat for each choice.
4. Set the title, auto-rotate speed, background (or transparent) and whether visitors may download the model.
5. **Export → Website viewer** saves `<name>-viewer.html`, a single file with the model and choices inside.
6. Put that file in your web app's public folder and embed it:

```html
<iframe src="/my-model-viewer.html" title="My model" style="width:100%;aspect-ratio:1/1;border:0" loading="lazy"></iframe>
```

To change a viewer later, open the exported `.html` back in the editor.

The viewer loads three.js 0.170 from cdn.jsdelivr.net. If your site has a Content Security Policy, allow that host in `script-src`.
