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
- `src/landing.html`, `src/editor.html`, `src/viewer.html`: sources. After editing them, run `node build.mjs`.
- `src/logo-catalog.mjs`: turns `data/seed/` (leagues, teams, logos) into `dist/data/logo-catalog.json` at build time.

## Logos & patches (cap)
Open the cap example, then press **Choose** on *Front logo* or *Side patch* in the **Logos & patches** section. Search a team (past names work too), pick a league, open a team, and tap a logo to try it on. Front suggestions are team logos (primary, alternate, cap logo, batting practice, wordmark); side suggestions are patches (anniversary, championship, event, memorial), but any logo can go in either spot. Logos are drawn onto the crown as decals from the original image files; the solid card some cap logos are drawn on is hidden with a separate mask, never by changing the image. They show in screenshots; the website viewer and GLB exports do not include them yet.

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
