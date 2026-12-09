# Model Studio — transfer notes

Everything needed to continue this project in a new session. Read this first.

- Repo: https://github.com/Eshu-Ruky/Model-studio (branch `main`)
- Live site: https://eshu-ruky.github.io/Model-studio/ (cap example: `#cap`, lamp: `#lamp`)
- Deploy: GitHub Actions (`.github/workflows/pages.yml`) builds and publishes on every push to `main`.
  Pages source must be set to "GitHub Actions" in the repo settings.

## What the project is

A browser tool to recolour and texture 3D models (GLB/glTF) and publish them as a 360° rotating viewer on a website.

- **Editor** (`src/editor.html`, built to `dist/index.html`): open/drop a model, click a part, change colour,
  roughness, metalness, apply built-in or uploaded textures, save "visitor choices" per part, export.
- **Viewer** (`src/viewer.html`): the exported single-file page. Auto-rotates, drag to orbit, scroll to zoom,
  swatches for each part with choices, screenshot button, optional GLB download. Embed with an iframe.
- **Exports**: website viewer (.html with the model base64-inlined), GLB, PNG screenshot. Inside a Claude
  artifact the GLB is zipped (artifact downloads don't allow .glb).
- Built-in examples: a procedural table lamp, and the strapback cap (`models/cap-strapback.glb`).

### Build

```bash
node build.mjs
```

Inlines `src/viewer.html` into `src/editor.html` → `dist/index.html`, copies `models/` → `dist/models/`.
No npm dependencies; three.js 0.170.0 loads from cdn.jsdelivr.net via an import map (both pages).

### How parts and groups work (editor + viewer)

- One part per **material**. Label = material name made readable (`crown_panel_1` → "Crown panel 1").
- **Groups**: materials with glTF extras `{"group": "crown"}` (Blender custom property `group`) form one part
  (e.g. "Crown"). Fallback: names like `crown_panel_N` group by prefix.
- Checkbox "Colour … separately" splits groups back into pieces.
- Materials with extras `{"shade": 0.82}` are thread: in a group they take the part colour × shade (darker),
  no texture. This is how stitching follows its fabric.
- Exported viewer data stores `mats: [...]` per part so a swatch recolours every material in the group.

## The cap model

Source: the owner's Meshy-generated 9FORTY-style scan from an earlier "Cap Studio" project.
Kept generic on the public site ("Strapback cap", `cap-strapback.glb`) because 59FIFTY/9FIFTY/9FORTY are
New Era trademarks.

### Parts in `models/cap-strapback.glb`

| Material | Group | Notes |
|---|---|---|
| crown_panel_1…5 | crown | re-cut along the real seams traced in the scan |
| back_arch_binding | crown | band round the back opening, even width |
| crown_stitching | crown (shade 0.82) | the scan's own crown stitching, brim fragments removed |
| crown_lining | — | inner lining; strips behind seams moved into the crown panels |
| brim, brim_edge | brim | rebuilt as one smooth closed solid (brimbuild.mjs): brim = top, brim_edge = the rounded fold at the edge |
| brim_stitching | brim (shade 0.82) | 8 rows following the edge (brimbuild.mjs) |
| underbrim | underbrim | underside of the rebuilt brim solid |
| underbrim_stitching | underbrim (shade 0.82) | 8 rows on the underside |
| button | — | rebuilt dome, seated into the crown |
| eyelets | — | rings rebuilt, centred on each vent hole |
| sweatband, adjustment_strip | — | strap edges cut straight |

The added keeper loop was removed at the owner's request.

### Rebuilding the cap (`tools/cap-repair/`)

```bash
cd tools/cap-repair
npm install
bash run.sh
cd ../..
node build.mjs
```

`run.sh` takes `source/cap-strapback-scan.glb` (the original scan) through every repair in order and writes
`models/cap-strapback.glb`. It takes about 2 minutes. Its last step used to be a Draco re-encode; that step is gone (full-quality rule). The pipeline now ends with a normals step (unit-length normals) and writes the uncompressed model (about 16.0 MB, not 3.2 MB). The committed `models/cap-strapback.glb` is this uncompressed model.
Intermediate files go to `tools/cap-repair/work/` (git-ignored).

| Step | Script | What it does |
|---|---|---|
| 0 | decode.mjs `decode` | removes Draco compression |
| 1 | fixbrim.mjs | brim strips → crown, crown bits → brim, rolled crown base edge that tapers into the crown at the ends |
| 2 | fix2.mjs | brim corner lips, back arch band trimmed to even width, keeper loop removed, `group: crown` tags |
| 3 | fix3.mjs + data/eyes.json | eyelet bumps flattened + new centred rings, crown fabric under the brim → underbrim, straight crown edge beside the strap |
| 4 | fix5.mjs + data/seams.json | five panels re-cut along the scanned seam creases |
| 5 | fix4b.mjs | new brim/underbrim stitch rows, thread materials, groups and shade |
| 6 | fix6.mjs + data/seams.json | stray crown-stitch fragments on the brim removed, lining pushed back inside the crown, lining behind seams → crown |
| 7 | rayfix.mjs | lining visible from outside (ray-cast from 96 directions) → nearest crown panel |
| 8 | button.mjs | new domed button, crown pressed flat under it |
| 9 | brimbuild.mjs | replaces the scanned brim, underbrim, edge binding and brim stitching with one smooth closed solid: outline = smooth curve r(angle) fitted to the scanned edge and pinned to the crown at ±`PH_END` (1.11 rad); top/underside = polynomial fits of the scan (keeps its downward curve); edge = half-round fold, slightly thicker (`BULGE`); new stitch rows top and underneath |
| 10 | normals.mjs | makes every NORMAL unit length; a zero-length normal is replaced by the area-weighted normal of its triangles, or by the normal of a vertex at the same position, or by (0,0,1). Only normal bytes change |
| 11 | `cp` | writes the result as is, uncompressed (no Draco re-encode; full-quality rule) |

Tuning is via environment variables set in `run.sh` (e.g. `ARCH_W`, `HALF`; for the brim: `PH_END`, `BULGE`, `INSET`, `ROWS`); defaults are in each script.

`data/seams.json` (seam curves) and `data/eyes.json` (eyelet centres/normals) were measured once from the scan with
`crease.py` + `seamfit.py` and `eye.py` (Blender's `bpy` + scipy, using `dump.py` to export vertices). They only
need re-running if the source scan changes. Blender: `pip install bpy==5.3.1 scipy` in a venv; pip `bpy` cannot
read Draco files, so decode first.

### Checking changes visually

No viewer harness is committed. In the session we used Playwright + Chromium (`--use-gl=swiftshader`) to render
the GLB from fixed angles with each material in its own colour, and clicked suspicious pixels with a raycaster to
see which material they belong to. That's the fastest way to find colour bleed: give the crown one colour,
everything else another, and look along seams and edges.

## Known remaining issues

- Crown seams are still the scan's own ridges, a bit heavier than a real cap, with a hairline in places.
  A proper fix is rebuilding the crown surface as five clean panels.
- A faint hairline next to one eyelet where its bump was smoothed.
- The 59FIFTY and 9FIFTY scans from the old project have not been repaired (same brim/crown problems likely).

## Ideas not done yet

- Visitor-facing "colour panels separately" toggle in the exported viewer.
- "Split by object" option in the editor.
- Repairing and adding the other two caps.
