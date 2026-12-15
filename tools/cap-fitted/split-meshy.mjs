// Split a single-mesh Meshy 59FIFTY GLB into independently colorable parts:
// crown_panel_1..6 (group: 'crown'), brim (group: 'brim'), underbrim (group: 'underbrim'),
// button, eyelets, and crown_lining — preserving exact vertex positions, normals, UVs,
// and full-resolution PBR normal + metallicRoughness maps, with a neutralized albedo
// texture so any color chosen in the 3D viewer renders accurately.
//
// Usage: node tools/cap-fitted/split-meshy.mjs <input.glb> <output.glb>

import {readFileSync, writeFileSync, unlinkSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const [inPath, outPath] = process.argv.slice(2);
if (!inPath || !outPath) {
  console.error('Usage: node tools/cap-fitted/split-meshy.mjs <input.glb> <output.glb>');
  process.exit(1);
}

const file = readFileSync(inPath);
const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('Not a GLB file');
const jsonLen = dv.getUint32(12, true);
const gltf = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLen)));
const binOff = 20 + jsonLen + 8;
const bin = file.subarray(binOff);

const prim = gltf.meshes[0].primitives[0];

function readAccessor(accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compCount = acc.type === 'VEC3' ? 3 : acc.type === 'VEC2' ? 2 : 1;
  const len = acc.count * compCount;
  if (acc.componentType === 5126) return new Float32Array(bin.buffer, bin.byteOffset + off, len);
  if (acc.componentType === 5125) return new Uint32Array(bin.buffer, bin.byteOffset + off, len);
  if (acc.componentType === 5123) return new Uint16Array(bin.buffer, bin.byteOffset + off, len);
  throw new Error(`Unsupported componentType ${acc.componentType}`);
}

const pos = readAccessor(prim.attributes.POSITION);
const norm = readAccessor(prim.attributes.NORMAL);
const uv = readAccessor(prim.attributes.TEXCOORD_0);
const indices = readAccessor(prim.indices);
const nVerts = pos.length / 3;
const nTris = indices.length / 3;

// 1. Neutralize the baseColor image (image 0) to full-resolution neutral grayscale fabric
//    so multiplying by any Three.js material color produces true dyed fabric while keeping
//    100% of the twill weave, seam AO, and stitch shading.
function getImageBytes(imgIdx) {
  const img = gltf.images[imgIdx];
  const bv = gltf.bufferViews[img.bufferView];
  const off = bv.byteOffset || 0;
  return {
    mimeType: img.mimeType,
    bytes: bin.subarray(off, off + bv.byteLength),
  };
}

const origBase = getImageBytes(0);
const origMR = getImageBytes(1);
const origNormal = getImageBytes(2);

const tmpIn = join(tmpdir(), `meshy-albedo-in-${process.pid}.jpg`);
const tmpOut = join(tmpdir(), `meshy-albedo-neutral-${process.pid}.jpg`);
writeFileSync(tmpIn, origBase.bytes);
execFileSync('python3', ['-c', `
from PIL import Image, ImageStat
im = Image.open(${JSON.stringify(tmpIn)}).convert("RGB")
r, g, b = im.split()
# Red cap albedo carries the strongest weave/stitch detail in the R channel (and G/B shadows).
# Blend 0.65*R + 0.25*G + 0.10*B, then gently lift midtone to ~232/255 so colors stay vivid
# and white renders crisp white while stitch valleys stay clearly defined.
gray = Image.merge("RGB", (r, g, b)).convert("L")
# Compute a weighted grayscale emphasizing R (the primary fabric luminance)
r_px = r.load(); g_px = g.load(); b_px = b.load()
w, h = im.size
out = Image.new("L", (w, h))
o_px = out.load()
# Fast LUT via point/blend using PIL Image.blend (C-speed)
rg = Image.blend(r, g, 0.25)
lum = Image.blend(rg, b, 0.10)
med = ImageStat.Stat(lum).median[0] or 160.0
scale = 232.0 / med
lut = [min(255, max(0, int(round(v * scale)))) for v in range(256)]
neutral = lum.point(lut).convert("RGB")
neutral.save(${JSON.stringify(tmpOut)}, format="JPEG", quality=95, subsampling=0)
print(f"Neutralized albedo {w}x{h}: median {med:.1f} -> 232")
`], {stdio: 'inherit'});
const neutralBaseBytes = readFileSync(tmpOut);
unlinkSync(tmpIn);
unlinkSync(tmpOut);

// 2. Measure empirical crown front-wall curve zCrownWall(x) at y in [-0.27, -0.21]
//    so the brim-to-crown split follows the exact physical seam.
const X_STEP = 0.01;
const xWallMaxZ = new Map();
for (let i = 0; i < nVerts; i++) {
  const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
  if (y < -0.27 || y > -0.21 || z < -0.15) continue;
  const k = Math.round(x / X_STEP);
  const prev = xWallMaxZ.get(k);
  if (prev === undefined || z > prev) xWallMaxZ.set(k, z);
}
function zCrownWall(x) {
  const kf = x / X_STEP;
  const k0 = Math.floor(kf), k1 = k0 + 1;
  const t = kf - k0;
  const z0 = xWallMaxZ.get(k0);
  const z1 = xWallMaxZ.get(k1);
  if (z0 !== undefined && z1 !== undefined) return z0 * (1 - t) + z1 * t;
  if (z0 !== undefined) return z0;
  if (z1 !== undefined) return z1;
  return -0.25;
}

// 3. Measure empirical brim midplane yMid(x, z) for brim triangles
const B_STEP = 0.02;
const brimYRange = new Map();
for (let i = 0; i < nVerts; i++) {
  const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
  if (y > -0.28) continue;
  if (z <= zCrownWall(x) + 0.012) continue;
  const key = `${Math.round(x / B_STEP)}_${Math.round(z / B_STEP)}`;
  let o = brimYRange.get(key);
  if (!o) { o = {minY: y, maxY: y}; brimYRange.set(key, o); }
  else { if (y < o.minY) o.minY = y; if (y > o.maxY) o.maxY = y; }
}
function brimMidY(x, z) {
  const key = `${Math.round(x / B_STEP)}_${Math.round(z / B_STEP)}`;
  const o = brimYRange.get(key);
  if (o) return 0.5 * (o.minY + o.maxY);
  // Linear fallback along brim slope
  return -0.349 - 0.12 * (z - 0.52);
}

// 4. Known exact feature coordinates on this Meshy 59FIFTY mesh
const CROWN_CX = 0.0;
const CROWN_CY = -0.22;
const CROWN_CZ = -0.245;
const BTN_CX = 0.0;
const BTN_CZ = -0.206;
const BTN_R = 0.059;
const BTN_MIN_Y = 0.391;

const EYELETS = [
  [0.222, 0.259, 0.249],   // Front-Right
  [-0.225, 0.258, 0.250],  // Front-Left
  [0.462, 0.255, -0.164],  // Mid-Right
  [-0.461, 0.255, -0.165], // Mid-Left
  [0.277, 0.250, -0.626],  // Back-Right
  [-0.277, 0.250, -0.626], // Back-Left
];
const EYELET_R = 0.035;

// Part definitions (order matches Cap Studio editor conventions)
const PARTS = [
  {name: 'crown_panel_1', extras: {group: 'crown'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'crown_panel_2', extras: {group: 'crown'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'crown_panel_3', extras: {group: 'crown'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'crown_panel_4', extras: {group: 'crown'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'crown_panel_5', extras: {group: 'crown'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'crown_panel_6', extras: {group: 'crown'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'brim',          extras: {group: 'brim'},      baseColorFactor: [1, 1, 1, 1]},
  {name: 'underbrim',     extras: {group: 'underbrim'}, baseColorFactor: [1, 1, 1, 1]},
  {name: 'button',        extras: undefined,            baseColorFactor: [1, 1, 1, 1]},
  {name: 'eyelets',       extras: undefined,            baseColorFactor: [1, 1, 1, 1]},
  {name: 'crown_lining',  extras: undefined,            baseColorFactor: [0.22, 0.23, 0.25, 1]},
];
const partTris = Object.fromEntries(PARTS.map(p => [p.name, []]));

// 5. Classify every triangle cleanly
for (let t = 0; t < nTris; t++) {
  const i0 = indices[t * 3], i1 = indices[t * 3 + 1], i2 = indices[t * 3 + 2];
  const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
  const cy = (pos[i0 * 3 + 1] + pos[i1 * 3 + 1] + pos[i2 * 3 + 1]) / 3;
  const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;

  const nx = (norm[i0 * 3] + norm[i1 * 3] + norm[i2 * 3]) / 3;
  const ny = (norm[i0 * 3 + 1] + norm[i1 * 3 + 1] + norm[i2 * 3 + 1]) / 3;
  const nz = (norm[i0 * 3 + 2] + norm[i1 * 3 + 2] + norm[i2 * 3 + 2]) / 3;

  // A. Top button
  if (cy > BTN_MIN_Y && Math.hypot(cx - BTN_CX, cz - BTN_CZ) < BTN_R) {
    partTris.button.push(i0, i1, i2);
    continue;
  }

  // B. Brim & Underbrim (everything protruding past the crown front-wall crease below y=-0.30)
  //    Use normal-aware crease test so the vertical crown hem stays on crown while horizontal visor goes to brim.
  const wallZ = zCrownWall(cx);
  const pastWall = cz > wallZ + 0.036 || (cz > wallZ + 0.014 && Math.abs(ny) > 0.42);
  if (cy < -0.30 && pastWall) {
    const midY = brimMidY(cx, cz);
    // Flat underside goes to underbrim; top visor + rounded outer edge stay on brim
    if (cy < midY - 0.004 && ny < -0.30) {
      partTris.underbrim.push(i0, i1, i2);
    } else {
      partTris.brim.push(i0, i1, i2);
    }
    continue;
  }

  // C. Check outer vs inner crown surface
  const rx = cx - CROWN_CX, ry = cy - CROWN_CY, rz = cz - CROWN_CZ;
  const outDot = nx * rx + ny * ry + nz * rz;
  if (outDot < -0.02) {
    partTris.crown_lining.push(i0, i1, i2);
    continue;
  }

  // D. 6 Embroidered eyelets (outer surface only)
  let isEyelet = false;
  if (cy > 0.18 && cy < 0.34) {
    for (let e = 0; e < 6; e++) {
      const [ex, ey, ez] = EYELETS[e];
      if (Math.hypot(cx - ex, cy - ey, cz - ez) < EYELET_R) {
        isEyelet = true;
        break;
      }
    }
  }
  if (isEyelet) {
    partTris.eyelets.push(i0, i1, i2);
    continue;
  }

  // E. 6 Outer crown panels divided along the 6 physical stitched seams (0°, ±53°, ±118°, ±180°)
  const ang = Math.atan2(cx - CROWN_CX, cz - CROWN_CZ) * 180 / Math.PI;
  let panel;
  if (ang >= 0 && ang < 53) panel = 'crown_panel_1';
  else if (ang >= 53 && ang < 118) panel = 'crown_panel_2';
  else if (ang >= 118) panel = 'crown_panel_3';
  else if (ang < -118) panel = 'crown_panel_4';
  else if (ang < -53) panel = 'crown_panel_5';
  else panel = 'crown_panel_6';
  partTris[panel].push(i0, i1, i2);
}

for (const p of PARTS) {
  console.log(`${p.name.padEnd(15)}: ${(partTris[p.name].length / 3).toLocaleString()} tris`);
}

// 6. Build the output uncompressed glTF 2.0 binary
//    Compact each part's vertex buffer so every mesh only stores its own referenced
//    vertices (exact original positions, normals, UVs — zero quality loss, ~11x faster
//    bounding-box & decal operations in Three.js) while sharing the 3 embedded PBR images.
const chunks = [];
let byteCursor = 0;
const bufferViews = [];
const accessors = [];

function pushChunk(buf, target) {
  const pad = (4 - (byteCursor % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    byteCursor += pad;
  }
  const offset = byteCursor;
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  chunks.push(b);
  byteCursor += b.byteLength;
  const bv = {buffer: 0, byteOffset: offset, byteLength: b.byteLength};
  if (target) bv.target = target;
  bufferViews.push(bv);
  return bufferViews.length - 1;
}

// Embedded PBR images: neutralized baseColor + original metallicRoughness + original normal
const baseImgBv = pushChunk(neutralBaseBytes);
const mrImgBv = pushChunk(origMR.bytes);
const normImgBv = pushChunk(origNormal.bytes);

const outImages = [
  {bufferView: baseImgBv, mimeType: 'image/jpeg'},
  {bufferView: mrImgBv, mimeType: origMR.mimeType},
  {bufferView: normImgBv, mimeType: origNormal.mimeType},
];
const outSamplers = [{magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497}];
const outTextures = [
  {sampler: 0, source: 0},
  {sampler: 0, source: 1},
  {sampler: 0, source: 2},
];

const outMaterials = [];
const outMeshes = [];
const outNodes = [];

for (let mIdx = 0; mIdx < PARTS.length; mIdx++) {
  const part = PARTS[mIdx];
  const tris = partTris[part.name];
  if (!tris.length) throw new Error(`Part ${part.name} has 0 triangles!`);

  // Compact vertices used by this part
  const remap = new Int32Array(nVerts).fill(-1);
  const usedVerts = [];
  const localIdx = new Uint32Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    const oldV = tris[i];
    let newV = remap[oldV];
    if (newV === -1) {
      newV = usedVerts.length;
      remap[oldV] = newV;
      usedVerts.push(oldV);
    }
    localIdx[i] = newV;
  }
  const lvCount = usedVerts.length;
  const lPos = new Float32Array(lvCount * 3);
  const lNorm = new Float32Array(lvCount * 3);
  const lUv = new Float32Array(lvCount * 2);
  const minP = [Infinity, Infinity, Infinity];
  const maxP = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < lvCount; i++) {
    const ov = usedVerts[i];
    const px = pos[ov * 3], py = pos[ov * 3 + 1], pz = pos[ov * 3 + 2];
    lPos[i * 3] = px; lPos[i * 3 + 1] = py; lPos[i * 3 + 2] = pz;
    if (px < minP[0]) minP[0] = px; if (px > maxP[0]) maxP[0] = px;
    if (py < minP[1]) minP[1] = py; if (py > maxP[1]) maxP[1] = py;
    if (pz < minP[2]) minP[2] = pz; if (pz > maxP[2]) maxP[2] = pz;
    lNorm[i * 3] = norm[ov * 3]; lNorm[i * 3 + 1] = norm[ov * 3 + 1]; lNorm[i * 3 + 2] = norm[ov * 3 + 2];
    lUv[i * 2] = uv[ov * 2]; lUv[i * 2 + 1] = uv[ov * 2 + 1];
  }

  const posBv = pushChunk(lPos, 34962);
  const normBv = pushChunk(lNorm, 34962);
  const uvBv = pushChunk(lUv, 34962);
  const idxBv = pushChunk(localIdx, 34963);

  const posAccIdx = accessors.length;
  accessors.push({bufferView: posBv, componentType: 5126, count: lvCount, type: 'VEC3', min: minP, max: maxP});
  const normAccIdx = accessors.length;
  accessors.push({bufferView: normBv, componentType: 5126, count: lvCount, type: 'VEC3'});
  const uvAccIdx = accessors.length;
  accessors.push({bufferView: uvBv, componentType: 5126, count: lvCount, type: 'VEC2'});
  const idxAccIdx = accessors.length;
  accessors.push({bufferView: idxBv, componentType: 5125, count: localIdx.length, type: 'SCALAR'});

  const mat = {
    name: part.name,
    pbrMetallicRoughness: {
      baseColorFactor: part.baseColorFactor,
      baseColorTexture: {index: 0},
      metallicRoughnessTexture: {index: 1},
      metallicFactor: 0.0,
      roughnessFactor: 0.92,
    },
    normalTexture: {index: 2},
    doubleSided: false,
  };
  if (part.extras) mat.extras = part.extras;
  outMaterials.push(mat);

  outMeshes.push({
    name: part.name,
    primitives: [{
      attributes: {POSITION: posAccIdx, NORMAL: normAccIdx, TEXCOORD_0: uvAccIdx},
      indices: idxAccIdx,
      material: mIdx,
    }],
  });
  outNodes.push({name: part.name, mesh: mIdx});
}

// Pad BIN chunk to 4-byte boundary
const binPad = (4 - (byteCursor % 4)) % 4;
if (binPad) {
  chunks.push(Buffer.alloc(binPad));
  byteCursor += binPad;
}
const binBuf = Buffer.concat(chunks, byteCursor);

const outGltf = {
  asset: {version: '2.0', generator: 'Model-Studio tools/cap-fitted/split-meshy.mjs'},
  scene: 0,
  scenes: [{name: '59FIFTY', nodes: outNodes.map((_, i) => i)}],
  nodes: outNodes,
  meshes: outMeshes,
  materials: outMaterials,
  textures: outTextures,
  images: outImages,
  samplers: outSamplers,
  accessors,
  bufferViews,
  buffers: [{byteLength: binBuf.byteLength}],
};

let jsonBuf = Buffer.from(JSON.stringify(outGltf), 'utf8');
const jsonPad = (4 - (jsonBuf.byteLength % 4)) % 4;
if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

const totalLen = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546C67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(totalLen, 8);

const jsonHdr = Buffer.alloc(8);
jsonHdr.writeUInt32LE(jsonBuf.byteLength, 0);
jsonHdr.writeUInt32LE(0x4E4F534A, 4);

const binHdr = Buffer.alloc(8);
binHdr.writeUInt32LE(binBuf.byteLength, 0);
binHdr.writeUInt32LE(0x004E4942, 4);

writeFileSync(outPath, Buffer.concat([header, jsonHdr, jsonBuf, binHdr, binBuf]));
console.log(`Wrote ${outPath} (${(totalLen / 1048576).toFixed(2)} MB)`);
