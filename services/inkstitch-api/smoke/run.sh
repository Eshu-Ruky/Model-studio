#!/usr/bin/env bash
# Builds the API image with the CLI commit in the Dockerfile and runs the samples in it. Then it
# opens the Embroidery Studio of the same commit in a browser and sews what it saves.
set -euo pipefail
cd "$(dirname "$0")/.."
docker build -t cap-studio-inkstitch .
mkdir -p smoke-out && chmod 777 smoke-out
docker run --rm -v "$PWD/smoke:/smoke:ro" -v "$PWD/smoke-out:/out" cap-studio-inkstitch \
  python /smoke/smoke_samples.py --out /out
bash ../../tools/shared-editor/check.sh
docker run --rm -v "$PWD/smoke:/smoke:ro" -v "$PWD/smoke-out:/out" cap-studio-inkstitch \
  python /smoke/smoke_editor.py /out
