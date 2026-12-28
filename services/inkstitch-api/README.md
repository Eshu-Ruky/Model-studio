# Cap Studio — Hosted Ink/Stitch CLI API

Dockerized FastAPI wrapper around [`Eshu-Ruky/cli-anything-inkstitch`](https://github.com/Eshu-Ruky/cli-anything-inkstitch) + Ink/Stitch v3.3.0 + Inkscape + curated OFL embroidery fonts (including variable-weight TTFs for custom thickness).

## Endpoints

- `GET /health` — Verifies `cli-anything-inkstitch`, Ink/Stitch binary, Inkscape, and fonts.
- `GET /fonts` — Lists the curated embroidery fonts with `puff_compatible` and variable `weights`.
- `POST /api/render` — Runs `cli-anything-inkstitch` on SVG artwork, raster PNG, or custom lettering (`tools text-to-satin` + `tools shapes-to-satin` + `tools sequence --cap` + `tools puff`), returns a transparent realistic stitched PNG (with 3D puff relief), exact stitch statistics, and base64 production files (`.dst`, `.pes`, `.jef`, `.exp`, `.svg`). With `preview: false` it makes only the machine files asked for: pictures go through the CLI's own tracer (at most 6 colours), a very detailed logo keeps its fills instead of satin, and a file of the wrong size is refused.
- `POST /api/studio/export` — The machine file of a design saved in the Embroidery Studio, sewn by Ink/Stitch.

## Local Docker Test

```bash
docker build -t cap-studio-inkstitch services/inkstitch-api
docker run -p 8080:8080 cap-studio-inkstitch
```

## Sample test

`smoke/run.sh` builds the image and makes five designs with the real engine: puff lettering, flat lettering, an SVG badge and the same badge as a PNG, and that PNG again as a direct download from the cap page (files only). It fails when a CLI step fails, a machine file is missing, the size is off, artwork is left without thread, or thread lands where the artwork is open. Pictures go to `smoke-out/`. Then it opens the Embroidery Studio of the same CLI commit in a browser, draws a shape, saves it, and sews it through `/api/studio/export` (`tools/shared-editor/check.sh`, `smoke/smoke_editor.py`). Run it before moving `CLI_REF` in the Dockerfile.

## Deploy to Google Cloud Run

```bash
gcloud run deploy cap-studio-inkstitch \
  --source services/inkstitch-api \
  --region us-central1 \
  --memory 2Gi \
  --cpu 2 \
  --timeout 180 \
  --allow-unauthenticated
```

Paste the resulting `https://cap-studio-inkstitch-....run.app` URL into Cap Studio's **Ink/Stitch API** button (or set `DEFAULT_INKSTITCH_API` in `src/vector/studio.mjs`).
