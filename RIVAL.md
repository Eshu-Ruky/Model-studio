# RIVAL.md — Deep Competitive Teardown of Ember Design (`emberdesign.net`)

> **Target**: `https://emberdesign.net` (Editor v2 + Full Platform Ecosystem)  
> **Research Date**: December 16, 2026  
> **Sources**: 14 live Editor v2 screenshots + official Ember Manual (`/manual`), Changelog (`/updates` through Dec 6, 2026), Pricing (`/pricing`), Design Summary (`/design-summary`), File Converter (`/convert`), Pixel Art (`/pixel-art`), and Ember Bridge (`/bridge`).  
> **Purpose**: Exhaustive engineering, UX, stitch-algorithm, and product teardown so Cap Studio can **rival and surpass** Ember Design — while leveraging our unique 3D headwear & real-time cap-modeling advantage.

---

## 1. Executive Summary & Positioning

**Ember Design** (`Ember Software, Inc.`) is a browser-native embroidery digitizing platform ("Figma for machine embroidery") built to disrupt legacy desktop suites like Wilcom (\$1,500–\$15,000), Hatch, and Embrilliance.

| Dimension | Ember Design |
|---|---|
| **Core Architecture** | 100% browser-based (Next.js web app + client-side stitch & file-format engine; no desktop install required; full mobile phone support added Nov 26, 2026). |
| **Digitizing Modes** | 3-tier hybrid workflow: **(1) Auto Digitize** (1-click image → stitches), **(2) Click-to-Stitch** (guided region selection), **(3) Full Manual Digitizing** (bezier/straight nodes, satin blocks, flow fields). |
| **Pricing Model** | **Free (\$0)** (5 private / 10 published projects, 7 fills, 3 runs, 23 fonts, pixel art, split hoop, commercial use) vs **Pro (\$9.99/mo, -17% yearly)** (unlimited projects, auto-digitize, click-to-stitch, auto-save, version history, 41 fills, gradient fill, 10 runs, auto redwork, map to path, 47 built-in fonts + TTF/OTF/TTC upload). |
| **Ecosystem Moat** | Community hub (`/explore` with CC0 / CC BY / CC BY-NC publishing & remixing), **Ember Bridge** (free open-source desktop Wi-Fi transfer app) + **Ember Link** (USB dongle for non-Wi-Fi machines), plus free standalone web utilities (`/convert`, `/design-summary`, `/pixel-art`). |
| **Key Blind Spot (Our Advantage)** | **Strictly 2D flat canvas.** No 3D garment/cap preview, no 59FIFTY/Snapback structured crown curvature, no multi-part hat colorway configurator, and paywalls auto-digitizing, custom fonts, and most stitch types. |

---

## 2. Editor v2 UI & Workspace Architecture (From Live Screenshots)

Ember's Editor v2 uses a **light/neutral infinite-grid canvas** framed by **floating dark-slate translucent panels** so the stitch artwork stays the focal point:

### 2.1 Layout Regions
1. **Top-Left Project Pill (`[Ember Logo] Untitled Embroidery ⌄`)**:
   - Dropdown Menu:
     - `Save` (`Ctrl+S`), `Save as...` (`Ctrl+Shift+S`), `Auto save` toggle (Pro-only)
     - `Export file`, `Export image`
     - `Measurements` inline toggle (`in` | `cm`)
     - `Insert project` (drop any existing project into the current canvas with images)
     - `Upload Embroidery` (import & edit existing machine files like `.pes`/`.dst`)
     - `Duplicate project`, `Delete project`
     - `Create New Project`, `My projects` (supports **nested folders inside folders** with preview thumbnails), `Explore`
     - `Language` selector (`US English`), `What's new`, `Discord`, `Getting started`, `Sign out`
2. **Top-Center Contextual Mode Hint Banner**:
   - Floating cyan-bordered pill showing the active tool + exact interaction instructions:
     - e.g., `T Adding Text — Type your text in the box on the left, then click Insert Text to place it.`
     - e.g., `Drawing Circle — Click to set the center, click again to set the radius.`
     - e.g., `Drawing Blocks — Left click to plot straight lines; right click or double click to plot curves. Click Enter to complete.`
     - e.g., `Drawing Closed Shape — Left click to plot straight lines; right click or double click to plot curves. Click Enter to complete.`
3. **Top-Right Action Bar**:
   - `Export` button (opens Export Modal) + blue `Share` button (opens Publish/Snapshot Modal with Title, Description, Tags, License `CC0 / CC BY / CC BY-NC / No license`).
   - Contextual **Dimensions Bar** above selection: `W [1.89 in] H [0.28 in]` with expandable `X / Y` position fields and an **Aspect-Ratio Lock** icon.
4. **Left Floating Panel — Shape / Tool Settings (Dynamic)**:
   - Dynamically swaps its sections depending on whether you are in Text mode, Outlined mode, Filled mode, or Satin Blocks mode (`Collapse all` button in header).
   - Starts with **COLOR** swatches (`[active swatches] [+]`), then **STITCH TYPE** (`Outlined` | `Filled`), then **RUN TYPE** (2×5 icon grid with gold crown badges on Pro items) or **FILL PATTERN** picker, followed by collapsible accordion sections.
5. **Bottom-Center Floating Editor Toolbar**:
   - Compact dark pill with keyboard-shortcut badges on every icon:
     - `Select (S)`
     - `Pan (Space)` (toggle or hold Spacebar)
     - `Measure (M)` (shows live imperial + metric distance; `Ctrl/Cmd` snaps to 15°)
     - `Open Shape (1)` (left-click = straight blue square node, right-click/double-click = curved node; `Enter` completes; `Ctrl/Cmd` snaps 15°)
     - `Closed Shape (2)` (same straight/curved plotting; auto-closes)
     - `Shape Primitives Submenu` (`Circle (3)`, `Rectangle (4)`, `Star`, `Triangle`, `Diamond`, `Heart`, etc.)
     - `Pen (5)` (freehand continuous drawing; auto-interpolates straight & curved nodes on mouse-up)
     - `Satin Blocks (6)` (point / counterpoint variable-width & variable-angle satin column strip tool — critical for pro lettering & organic shapes)
     - `Text (T)`
     - `Auto-Digitize / Click-to-Stitch`
     - `Stitch Player` (live stitch-out simulator with scrubber + speed multiplier)
     - `Realistic View (V)` (toggles stitch-shaded 3D thread view vs vector/schema view)
6. **Bottom-Left Zoom & History Controls**:
   - `100% ⌄` editable zoom input (click percentage, type number, press Enter) + menu: `Zoom in`, `Zoom out`, `Reset zoom (Ctrl/Cmd+0)`, `Zoom to fit (Shift+1)`, `Zoom to selection (Shift+2)`, and **`Actual size 1:1 (Shift+3)`** with an interactive **Screen Calibration Ruler** (mm or inches) so 1:1 matches real physical sew size!
   - `Undo` / `Redo` buttons right beside zoom.
7. **Right Docked Sidebar + Vertical 6-Icon Rail**:
   - **Icon 1 — Shape Sequencer (Layers / Sew Order)**:
     - Top bar: `Filter` (by stitch type, color, visible/hidden, locked/unlocked, errors, group — shown as removable chips), `Sort` (display-only sort by sequence, name, stitch type, color, stitch count without altering sew order), `Search`.
     - Cards: Thumbnail preview with eye-toggle (`👁`), Shape Name, Stitch Type subtitle (e.g., `Single run`), editable **Sequence Number badge** (click & type exact sew position!), color swatch, and settings gear. Drag anywhere on card to reorder.
   - **Icon 2 — Color Steps / Thread Sequencer**:
     - Groups consecutive shapes of the same thread color into sewing steps (e.g., `Step 1 · Black · 0020 · 3 shapes · 1–3`).
   - **Icon 3 — Reference Images**:
     - Upload & manage background reference images (`PNG, JPEG, SVG, EPS, WEBP, HEIC`) + dropped **Hoop Templates** (`4×4, 5×7, 6×10, 8×8, 8×10, 8×12, 9×14`, or Custom `0.5–24 in` with sewing field + center marks).
   - **Icon 4 — Color Palette / Thread Library**:
     - Tabs: `All` | `Brands` | `Selected` + `Search all colors...` + Eyedropper (`🧪`).
     - **15,809 real thread colors across 78 commercial brands** (e.g., Mettler Fine Embroidery, Madeira, Arc Rayon, Aurifil Cotton, Brother Country, Coats Sylko, Durak Polysoft, Fufu Rayon, Gunold Cotty/Poly/Sulky/Glitter/Glowy/Mety, Applique, Default). Each swatch shows color chip, name, thread number (`0002`, `0821`), and brand.
   - **Icon 5 — Project Settings**:
     - `Visibility`: toggles for `Wireframe (Shift+V)`, `Jumps`, `Trims`, `Tie-ons`, `Selected control points`, `Selected needle points`, plus `Crosshair cursor` (with color swatches), `Show rulers` (with draggable **Guidelines**), `Cursor position` readout, `Snap to grid` (`Fine grid 2–12`), `Snap to objects` (magenta edge/center alignment guides + centered crosshair).
     - `Units & grid` (inches / cm, ruler calibration).
     - `Ties & trims` (project-wide dynamic rules: `Long jumps` threshold in mm, `Always`, or `Off` for Tie-on, Tie-off, and Trim).
     - `Fills` (`Auto satin guides`, `Auto start/end` routing).
     - `Cursor & interface`.
   - **Icon 6 — Project Info**:
     - `Project name`, `Dimensions` (`0.00 × 0.00 in`), `Shapes`, `Color changes`, `Total colors`, `Stitch count`, and `Open design summary` button.

---

## 3. Complete Stitch Engine & Parameter Specification

All stitch parameters in Ember are stored in **millimeters (mm)** and **degrees (°)**, dynamically shown/hidden per stitch type, and support **Editor Defaults** (user-saved defaults for new shapes/projects) plus **Copy/Paste Shape Properties**.

### 3.1 Outline Run Types (10 Total: 3 Free, 7 Pro)

| # | Run Type | Tier | Behavior & Exact Parameters |
|---|---|---|---|
| 1 | **Single Run** | Free | Single pass of running stitches along path. Params: `Stitch Length (mm)` (default `1.5 mm`), `Stitch Tolerance (mm)` (min `0.1 mm`, default `0.2 mm` — max chord deviation from curves/corners). |
| 2 | **Triple Run (Bean)** | Free | Forward–back–forward along path for bold thin outlines. Params: `Stitch Length (mm)`, `Stitch Tolerance (mm)`. |
| 3 | **Satin** | Free | Side-to-side column along path. Params: `Width (mm)`, `Density (mm)` (default `0.32 mm`), `Pull Compensation (mm)` (default `0.20 mm`, symmetric on both sides), **Split Satin** (`Enabled`, `Max Width` default `7.0 mm`, `Stagger` toggle with `Cycles` default `4` and `Amount` default `2.0 mm`), **Density Control** (`Fractional Spacing` `0.0 Outside – 0.5 Center – 1.0 Inside`, default `0.33`; `Stitch Shortening` toggle + `Trigger Spacing` default `50%` to prevent inner-curve thread buildup), **Smart Corners** (pointed → curved → squared) & **End Caps** (`Start` / `End` sliders for open columns), **Feathering**, and **Stackable Underlays**. |
| 4 | **Zigzag** | Pro | Open zigzag across a 2-rail column (width stored separately from Satin). Params: `Width (mm)`, `Density (mm)` (same-rail penetration spacing), `Smart Corners`, `End Caps`, `Underlays`. |
| 5 | **Double Zigzag** | Pro | Zigzag pass + return pass on opposite phase so stitches cross into an X-lattice. Same params as Zigzag + `Underlays`. |
| 6 | **Faux Merrow** | Pro | Gathered merrow-style patch border edge (critical for hats/patches!). Params: `Width (mm)`, `Density (mm)`, `Fan spacing (mm)`, `Fan spread (%)` (lower = tighter gathered roots), `Binding depth (mm)` (locking stitch inward reach), `Flip fan side`, `End Caps`, `Underlays`. |
| 7 | **E-Stitch (Blanket)** | Pro | Appliqué tackdown border: stem run + perpendicular teeth. Params: `Stitch Length (mm)`, `Width (mm)`, `Flipped` (inward vs outward teeth). |
| 8 | **Double Rope Run** | Pro | Two interlaced twisted runs for decorative borders. Params: `Stitch Length (mm)`, `Width (mm)`. |
| 9 | **Triple Rope Run** | Pro | Three interlaced twisted strands. Params: `Stitch Length (mm)`, `Width (mm)`. |
| 10 | **Manual** | Pro | Direct stitch-by-stitch manual needle placement (no auto-generated pattern). |

### 3.2 Stackable Underlays (Outlines & Satin Blocks)
Ember allows adding **multiple underlays** (`+ Add Underlay`, collapsible list `Underlay 1`, `Underlay 2`, ...) stitched before the cover pass:
- **Center**: Single run down column centerline (`Length mm`).
- **Contour**: Edge-following run inside column (`Length mm`, `Inset mm`, `Cap Inset mm`).
- **Zig Zag**: Stabilizing zigzag across column (`Length mm`, `Density mm`, `Inset mm`, `Cap Inset mm`).

### 3.3 Fill Patterns (41 Total: 7 Free, 34 Pro) & Fill Controls
Confirmed fill families & advanced fill features:
- **Standard / Pattern Fills**: Tatami (with brick/staggered offsets), Brick, Rope, Hexagon, Cross Stitch, Circular Fill, Satin Fill (with **Automatic Satin Angles** that follow bending shapes + manual `Edit angles` override), and 30+ decorative motif/textured fills.
- **Organic / Flow-Field Fills**:
  - **Contour Fill**: Concentric lines following the shape outline & holes (`Separation mm`, no stitch angle).
  - **Streamlines & Wave Fill**: Steered by multiple user-drawn curved **Flow Fields** (`Edit flow field`, `Separation mm`).
  - **Meander Fill**: Space-filling wandering running-stitch path (`Separation mm`, `Smoothness 0–1`, default `1.5 mm` stitch length).
  - **Stemstitch Fill**: Same wandering path sewn as angled diagonal hand-stem stitches (`Width mm`, `Spacing mm`, `Angle °`, `Strokes` single or triple).
- **Curved Angles**: Bend tatami and pattern fill rows along a draggable bezier curve through the shape (compatible with gradient, pull comp, feathering, skip-last-stitch).
- **Gradient Fill (Pro)**: Variable density fade across a fill (automatically disables `Skip last stitch` by default).
- **Fill Settings & Stitch Effects**:
  - **Stitch Angle Dial**: Interactive circular dial + numeric input (disabled when multi-angle).
  - **Pull Compensation (mm)**: Expands fill along stitch axis to counter fabric draw-in.
  - **Skip Last Stitch** (default ON): Drops the final needle point of each fill row to reduce edge bulk.
  - **Feathering**: Randomizes stitch overshoot past edges (`Balance` left/both/right, `Raggedness mm`, `Include hole edges`).
  - **Hand Stitch (v2)**: Organic handmade jitter without moving travel/underlay (`Length` jitter along stitch, `Angle` jitter across stitch, `Count` extra forward/back passes).
- **Path Settings (Shared on All Outlines & Fills except Manual)**:
  - **Round Corners (mm)**: Fillets sharp corners before stitch generation (`0 mm` = sharp).
  - **Inset / Outset (`-20 mm` to `+20 mm`)**: Offsets sew path inward/outward (on fills, holes automatically offset in the opposite direction to stay open!).

### 3.4 Routing, Start/End & Automation
- **Automatic Start/End** (on by default): Dynamically places unset start/end points at the closest spot to the previous/next shape of the same color to minimize jumps and trims. Shortcut `J` forces recompute on selection.
- **Auto-Digitize (Pro)**: 1-click raster image → multi-layer segmented embroidery.
- **Click-to-Stitch (Pro)**: User sets desired fill/run settings, then clicks regions of an uploaded image to digitize only selected areas.
- **Automatic Redwork (Pro)**: Converts line-art drawings into a single continuous Eulerian-style double/triple-run path with zero jumps/trims.
- **Outline Shape (`O`) & Insert Border (`B`)**: Generates clean offset outline shapes around selections (merges overlapping shapes; insets holes).
- **Map to Path (Pro)**: Maps lettering or repeated shapes along any arbitrary bezier curve (`Text on Arc` is a 2-click shortcut with `Arch up / Arch down` + `Curve` slider).
- **Hole Cutting & Boolean Operations**: Cut holes inside fills; groups move/flip/align as one unit.

---

## 4. Lettering & Typography System

- **47 Built-in Hand-Digitized Fonts** (23 Free + 24 added Dec 1, 2026 including scripts like Lobster/Great Vibes/Dancing Script, handwriting like Caveat/Kalam, and bold display faces like Bebas Neue/Black Ops One/Titan One).
- **Satin-Block Output**: Every character inserts as an editable satin-block group — resizing on canvas dynamically recomputes stitch density rather than scaling raw stitches.
- **Custom Font Upload (Pro)**: Upload `.TTF`, `.OTF`, or `.TTC` files; Ember auto-digitizes glyph outlines into satin blocks (improved Oct 18, 2026).
- **Live Stitched Font Previews**: Typing your text previews your *actual words* stitched in every font inside the dropdown, and hovering a font live-previews it on the canvas before committing.

---

## 5. Export, Production Summary & Machine Ecosystem

### 5.1 Supported Machine Formats (100% Client-Side Engine)
| Format | Machine Brand |
|---|---|
| **PES / PEC** | Brother, Babylock |
| **DST** | Tajima, Barudan (commercial standard) |
| **JEF** | Janome |
| **VP3 / HUS / VIP** | Husqvarna Viking, Pfaff |
| **EXP** | Melco |
| **XXX** | Singer |
| **U01 / TBF / G-code** | Barudan / Tajima / CNC (supported in Converter & Summary) |

### 5.2 Export Modal & Design Summary (From Screenshots `011115` & `011123`)
- **Export Modal**: Shows header card (`SIZE`, `STITCHES`, `SHAPES`, `color changes · trims`), editable `File name`, format dropdown (`PES ⌄`), and 4 production cards:
  1. **Design Summary**: Full-screen modal (`Overview` | `Diagnostics` tabs) with Dimensions, Stitch Count, Colors/Steps, `Color Changes · Trims · Stops`, stitch preview, **Sewing Sequence** step-by-step list, **Thread Preparation** list (thread brand + code + steps), and **Download PDF** (`Paper size: Letter`, `Single Sheet`, `Include Diagnostics`).
  2. **Split Hoop**: Automatically chops oversized designs into overlapping multi-hoop files (~5 mm overlap strip placed where fewest stitches cross, 2 mm sew-into overlap, automatic **basting alignment lines**, packaged as a ZIP with a sewing guide).
  3. **Worksheet**: Direct printable PDF production sheet.
  4. **Origin**: Configurable stitch origin (`Top left`, `Center`, etc.).
- **Send to Machine**: Direct Wi-Fi transfer via **Ember Bridge** (open-source macOS/Windows/Linux tray app) to Wi-Fi Brother machines or the **Ember Link** USB-emulating Wi-Fi dongle.

### 5.3 Standalone Acquisition Tools (SEO Funnel)
Ember drives free organic traffic into the editor with three zero-signup, client-side web tools:
1. `/convert` — Instant browser-side embroidery format converter (10 formats).
2. `/design-summary` — Drop any `.pes`/`.dst`/etc. file to inspect stitches, size, trims, and color steps privately in-browser.
3. `/pixel-art` — 32×32 pixel-art embroidery painter with 1-click "Edit in Ember".

---

## 6. Power-User UX Polish & Shortcuts Worth Adopting

- **Hover Outline & Stack Stepping**: Hovering highlights shape edges (yellow if locked); pressing `[` and `]` steps through stacked shapes under the cursor; `Tab` / `Shift+Tab` walks the sequencer.
- **Smart Resize Modifiers**: `Shift`-drag resizes from center; `Ctrl/Cmd` toggles aspect-ratio lock; `Ctrl/Cmd`-drag locks move to H/V axis.
- **Progressive `Escape`**: 1st press exits pan or drops half-drawn shape/edit; 2nd press returns to Select; 3rd press clears selection (or stops Stitch Player).
- **Align & Justify**: Align left/center/right/top/middle/bottom + **Justify horizontally/vertically** (even spacing for 3+ shapes).
- **Right-Click Context Menu**: Copy/Paste properties, Insert Border (`B`), Outline Shape (`O`), Insert Hoop, transparency, visibility toggles.

---

## 7. Strategic Blueprint: How Cap Studio Can Rival & Beat Ember

| Capability Area | Ember's Strength | How Cap Studio Matches & Beats It |
|---|---|---|
| **3D Headwear Visualization** | **None** (flat 2D canvas only) | **Our Killer Moat**: Live 3D New Era `59FIFTY` Fitted & Snapback preview with real crown curvature, 6-panel colorways, brim/underbrim/eyelets, and 3D thread-relief decals. |
| **Auto-Digitizing & Custom Fonts** | Paywalled behind \$9.99/mo Pro | **Free & local-first** in Cap Studio: multi-color raster-to-vector tracer, editable bezier/node paths, and `.TTF/.OTF` font support with zero paywalls or account wall. |
| **Core Commercial Stitch Engine** | 10 runs, 41 fills, pull comp, split satin, smart corners, stackable underlays | Implement high-impact commercial hat stitches first: **Tatami, Satin, Faux Merrow (patch borders), Triple/Bean Run, Zigzag, Double Zigzag, E-Stitch, Pull Compensation, Path Inset/Outset, Split Satin, Stitch Shortening, and Center/Contour/ZigZag/Tatami Underlays**. |
| **Cap-Specific Digitizing** | Generic flat hoops (`4×4`, `5×7`, etc.) | Ship **cap-frame presets** (`55mm Side`, `70mm Front Crown`, `95mm Oversized`, `2.25" max crown height warning` for structured 59FIFTY) + automatic **center-out / bottom-up cap sew-order** optimization (critical on curved cap drivers to prevent puckering!). |
| **3D Puff Foam Mode** | Not specialized | Add a **3D Puff Embroidery preset** (high-density `0.18–0.22 mm` satin, capped ends, zero/minimal underlay, raised 3D displacement preview on the 59FIFTY crown!). |
| **Machine Export & Production Sheet** | 8+ formats, Printable PDF Worksheet, Design Summary, Split Hoop | Export **`.DST` (Tajima/Barudan)** + **`.PES` (Brother/Babylock)** + **`.EXP`/`.JEF`** + **Printable Production Worksheet** (dimensions in `mm`/`in`, stitches, trims, color changes, sewing sequence, Madeira/Brother thread codes). |
| **Visibility & Diagnostics** | Jumps, Trims, Needles, Wireframe, Stitch Player speed, 1:1 Screen Calibration | Add **Jumps**, **Needle Points**, **Wireframe** overlays, **1×/4×/10× Stitch Player**, **`mm`/`in` toggle**, and **Mode Hint Banner** directly in Vector & Stitch Studio. |
| **Standalone Tools** | `/convert`, `/design-summary`, `/pixel-art` | Zero-install browser-side **`.DST`/`.PES` Inspector & Cap Previewer** (drop any machine file and see it stitched live on a 3D 59FIFTY cap!). |
