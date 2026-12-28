#!/usr/bin/env bash
# Puts the shared embroidery editor on the built site, at dist/embroidery/.
# It comes from cli-anything-inkstitch at the commit the API uses (CLI_REF in its Dockerfile),
# so the editor and the engine that sews its designs are always the same version.
# The editor is built on tatami.ninja by Anam Ahmed; its NOTICE.md is installed with it.
#   node build.mjs && bash tools/shared-editor/install.sh
# CLI_SOURCE=<folder> takes a local copy of the CLI repository instead.
set -euo pipefail
cd "$(dirname "$0")/../.."
source="${CLI_SOURCE:-}"
if [ -z "$source" ]; then
  pin="$(sed -n 's/^ARG CLI_REF=//p' services/inkstitch-api/Dockerfile)"
  [ -n "$pin" ] || { echo "No CLI_REF in the Dockerfile" >&2; exit 1; }
  source="$(mktemp -d)"
  trap 'rm -rf "$source"' EXIT
  curl -fsSL --retry 3 "https://codeload.github.com/Eshu-Ruky/cli-anything-inkstitch/tar.gz/$pin" \
    | tar -xz -C "$source" --strip-components=1
fi
python3 - "$source" <<'PY'
import sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "src/cli_anything_inkstitch"))
import editor_install
site = editor_install.read_site(Path("tools/shared-editor/site.json"))
done = editor_install.install(Path("dist/embroidery"), "/embroidery/", site)
print(f"installed the embroidery editor: {done['files']} files in dist/embroidery/")
PY
