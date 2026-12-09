#!/usr/bin/env bash
# Rebuilds models/cap-strapback.glb from the original scan. Run from this folder after `npm install`.
set -euo pipefail
cd "$(dirname "$0")"
W=work; mkdir -p $W
node decode.mjs source/cap-strapback-scan.glb $W/00-raw.glb decode                       # remove Draco compression
ABOVE=0.004 WELT_R=0.010 WELT_UP=0.005 node fixbrim.mjs $W/00-raw.glb $W/01.glb           # crown/brim split, crown base roll
ARCH_W=0.03 node fix2.mjs        $W/01.glb $W/02.glb                                      # brim corners, back arch band, keeper loop removed
node fix3.mjs                    $W/02.glb $W/03.glb data/eyes.json                       # eyelets re-centred, strap edge, crown under brim
node fix5.mjs                    $W/03.glb $W/04.glb data/seams.json                      # panels re-cut along the scanned seams
node fix4b.mjs                   $W/04.glb $W/05.glb                                      # brim stitch rows, thread materials + groups
HALF=0.004 node fix6.mjs         $W/05.glb $W/06.glb data/seams.json                      # stray brim stitches, lining pushed in
BTN_EX=0.06 node rayfix.mjs      $W/06.glb $W/07.glb                                      # lining visible from outside -> crown
node button.mjs                  $W/07.glb $W/08.glb                                      # new seated button
node brimbuild.mjs              $W/08.glb $W/09.glb                                      # brim rebuilt as one smooth solid + stitch rows
node normals.mjs                $W/09.glb $W/10.glb                                      # unit-length normals; zero-length normals replaced
cp $W/10.glb ../../models/cap-strapback.glb                                              # final model stays uncompressed: no Draco re-encode (full-quality rule)
echo "wrote models/cap-strapback.glb — now run: node build.mjs (in the repo root)"
