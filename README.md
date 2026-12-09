# Model Studio

Recolor and texture GLB/glTF models in the browser, set up colour and material choices for visitors, and export a 360° rotating viewer for your website.

## Live editor
https://eshu-ruky.github.io/Model-studio/ (deployed by GitHub Actions on every push to `main`).

## Examples
Open an example from the **Example** menu, or link straight to it:
- https://eshu-ruky.github.io/Model-studio/#lamp (table lamp, built in)
- https://eshu-ruky.github.io/Model-studio/#cap (strapback cap, `models/cap-strapback.glb`)

## Files
- `dist/`: build output, not committed. Run `node build.mjs`, then open `dist/index.html` from a web server. GitHub Pages publishes that build.
- `models/`: example models, copied into `dist/models/` by the build. `assets/logos/` is copied the same way when present.
- `src/editor.html`, `src/viewer.html`: sources. After editing them, run `node build.mjs`.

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
