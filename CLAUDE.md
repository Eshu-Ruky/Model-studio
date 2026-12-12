> Taking over this project? Read [HANDOFF.md](HANDOFF.md) first.

# Model Studio

Browser tool to recolour/texture GLB models and export a 360° website viewer. Live: https://eshu-ruky.github.io/Model-studio/ (cap example: `#cap`).

- Full project notes (parts, cap repair pipeline, known issues): read `TRANSFER.md` before working on the cap.
- Sources: `src/landing.html`, `src/editor.html`, `src/viewer.html`. Build: `node build.mjs` → `dist/index.html` (landing) & `dist/studio.html` (editor). No npm deps; three.js 0.170 from cdn.jsdelivr.net.
- Cap model: `models/cap-strapback.glb`, rebuilt from the scan by `tools/cap-repair/run.sh` (`npm install` there first, ~3 min). Never hand-edit the GLB.
- Pushing to `main` deploys the live site (GitHub Actions). Ask before pushing to `main`.
