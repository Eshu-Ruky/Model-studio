# Current schema

**There is no database in this repo today.** (Checked on branch `main` at `8d54c94`.)

## Stack

- Static, build-free web app: `src/editor.html` and `src/viewer.html`, inlined by `node build.mjs` into `dist/index.html`.
- three.js 0.170 is loaded from cdn.jsdelivr.net through an import map. There are no npm runtime dependencies.
- Hosting: GitHub Pages, deployed by `.github/workflows/pages.yml` on every push to `main`.
- `tools/cap-repair/` holds offline Node/Python scripts that rebuild `models/cap-strapback.glb`. Its `data/*.json` files are mesh-repair inputs, not app data.

## Where state lives now

| Data | Where | Format |
|---|---|---|
| 3D models | `models/*.glb`, copied to `dist/models/` | glTF binary |
| Part grouping and thread shade | glTF material `extras` (`{"group": "crown"}`, `{"shade": 0.82}`) | inside the GLB |
| Visitor choices, title, rotation, background | inlined into the exported `<name>-viewer.html` (`mats: [...]` per part) | JSON inside HTML |
| Example list | hard-coded in `src/editor.html` (`fetch(ex.url)`) | JS |

There are no tables, columns, relationships, indexes, ORM models, Supabase or Prisma config, SQL files, or migrations.
Nothing is persisted on the server, and the app does not use `localStorage` or `IndexedDB` for project data.

## Consequences for the logo database

- The first schema will be brand new, so there is nothing to migrate or keep compatible with.
- A static GitHub Pages site can't query a database at runtime. Until a backend exists (Supabase, for example), the app reads the JSON seed (`data/seed/logos.json`) plus static image files. The SQL schema in [logo-schema.md](logo-schema.md) is written so the same seed loads into Postgres or SQLite unchanged later.
- `build.mjs` copies only `models/` into `dist/`. To serve `assets/logos/` from Pages, the build needs a matching copy step. That isn't done here, because the build and UI belong to another branch.
