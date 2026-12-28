#!/usr/bin/env bash
# Opens the installed editor in a real browser, draws a shape and saves it as the site would.
# The check comes from the CLI at the pinned commit, next to the editor's source.
set -euo pipefail
cd "$(dirname "$0")/../.."
pin="$(sed -n 's/^ARG CLI_REF=//p' services/inkstitch-api/Dockerfile)"
site="$PWD/dist/embroidery"
out="$PWD/services/inkstitch-api/smoke-out"
mkdir -p "$out"
node build.mjs
bash tools/shared-editor/install.sh
work="$(mktemp -d)"
curl -fsSL --retry 3 -o "$work/site-check.mjs" \
  "https://raw.githubusercontent.com/Eshu-Ruky/cli-anything-inkstitch/$pin/editor/scripts/site-check.mjs"
cd "$work"
npm install --silent --no-save playwright@1.64.1
npx playwright install --with-deps chromium > /dev/null
node site-check.mjs "$site" /embroidery/ "$out"
