#!/usr/bin/env node
// Procedural photorealistic 6-panel structured flat-brim fitted cap generator -> models/cap-fitted.glb
// Zero external dependencies. Outputs a full-quality, uncompressed glTF 2.0 GLB with:
// - Authentic boxy high-crown 59FIFTY silhouette & flat stiff visor proportions
// - Embedded lossless 512x512 seamless diagonal twill weave normal map (normalTexture)
// - Unit-length outward normals, clean TEXCOORD_0 on every part, and Model Studio material extras

import {writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateSync} from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, '../../models/cap-fitted.glb');

// ---------------------------------------------------------------------------
// Vector math helpers
// ---------------------------------------------------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => {
  const l = len(a);
  return l > 1e-10 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------
// Pure-Node Lossless PNG Encoder + Seamless 2x2 Diagonal Twill Normal Map
// ---------------------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}
function encodeRGBPNG(width, height, rgb) {
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0; // filter: None
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (1 + width * 3) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  const idat = deflateSync(raw, {level: 9});
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', new Uint8Array(0))];
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

// Generate seamless 512x512 2x2 diagonal polyester twill normal map (real fitted cap weave)
function generateTwillNormalPNG(size = 512, repeats = 32, strength = 1.65) {
  const height = new Float32Array(size * size);
  const period = size / repeats; // 16 px per 4-thread twill cycle (4 px per thread)
  const twoPi = Math.PI * 2;

  // Deterministic tileable micro-noise for organic yarn variation
  const hash = (x, y) => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  for (let y = 0; y < size; y++) {
    const v = (y / period) * twoPi;
    for (let x = 0; x < size; x++) {
      const u = (x / period) * twoPi;
      // Classic 2x2 right-hand diagonal twill rib (45 deg):
      // Primary diagonal wale + perpendicular warp/weft yarn crossing ridges
      const diag = Math.sin(u + v);
      const diag2 = 0.25 * Math.sin(2 * (u + v));
      const warp = Math.cos(u * 2) * (0.5 + 0.5 * Math.sin(u + v));
      const weft = Math.cos(v * 2) * (0.5 - 0.5 * Math.sin(u + v));
      // Subtle tileable low-frequency weave slub + fine brushed wool-blend fiber grain
      const slub = 0.08 * Math.sin((x / size) * twoPi * 4 + (y / size) * twoPi * 2)
                 + 0.14 * (hash(x & 127, y & 127) - 0.5)
                 + 0.08 * (hash((x * 3) & 255, (y * 3) & 255) - 0.5);
      height[y * size + x] = 0.54 * diag + diag2 + 0.28 * warp + 0.22 * weft + slub;
    }
  }

  // Convert heightfield to tangent-space RGB normal map (periodic wrap for seamless tiling)
  const rgb = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * 0.5 * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * 0.5 * strength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const nx = -dx * inv;
      const ny = -dy * inv;
      const nz = inv;
      const k = (y * size + x) * 3;
      rgb[k] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      rgb[k + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      rgb[k + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
    }
  }
  return encodeRGBPNG(size, size, rgb);
}

// ---------------------------------------------------------------------------
// Cap Master Dimensions (1 unit ≈ 150 mm; +Y up, +Z front, -X viewer-left)
// Proportions calibrated directly against real New Era 59FIFTY reference photos
// ---------------------------------------------------------------------------
const CAP = {
  rx: 0.590,           // half-width (left-right, X) ~88.5 mm
  rz: 0.672,           // half-depth (front-back, Z) ~100.8 mm
  height: 0.915,       // tall structured New Era 59FIFTY high-crown height (~137 mm, H/W ~0.775)
  frontBumpZ: 0.030,   // proud structured buckram forehead fullness
  hemRiseFront: 0.004, // clean level hem at front brim join
  brimHalfAng: 62.5 * Math.PI / 180, // brim attachment half-angle (~±62.5°)
  brimLength: 0.515,   // authentic full-depth 59FIFTY flat visor (~77 mm)
  brimMaxHalfW: 0.620, // broad 59FIFTY visor emerging cleanly from temples
  brimThick: 0.029,    // stiff 59FIFTY visor core thickness (~4.3 mm)
  brimPitch: -0.004,   // dead-level authentic flat bill stance
  brimCamber: -0.006,  // crisp flat visor with minimal natural lateral arch
  brimBulge: 0.0024,   // rounded fabric edge fold fullness
  brimRows: 8,         // 8 concentric parallel stitch rows top & bottom
  liningOffset: 0.018, // interior lining inward offset
  sweatOffset: 0.025,  // interior sweatband inward offset
  sweatHeightV: 0.23,  // sweatband vertical span (~33 mm)
  buttonR: 0.056,      // low-profile fabric-covered squatchee button (~16.8 mm dia)
  buttonH: 0.034,      // authentic button crown height visible over high crown
  eyeletV: 0.585,      // authentic 59FIFTY eyelet height on tall structured crown
  eyeletROut: 0.028,   // compact embroidered eyelet outer radius (~4.2 mm)
  eyeletRIn: 0.0125,   // crisp dark puncture vent radius (~1.9 mm)
  uvScale: 1.0,        // uniform world-units per UV unit
};

// 6 seam angles in radians (0 = front +Z, -pi/2 = viewer-left -X, +pi/2 = viewer-right +X, ±pi = back -Z)
const SEAM_ANGLES = [0, 1, 2, 3, -2, -1].map(k => k * Math.PI / 3);

function angDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------------------
// Crown parametric surface: crownPos(theta, v, includeSeams)
//   Authentic high-crown New Era 59FIFTY silhouette:
//   - Tall, upright structured front buckram wall with proud forehead fullness
//   - Distinct high shoulders turning cleanly into a broad top plateau
//   - Naturally tapered rear 4 panels following the back of the head
// ---------------------------------------------------------------------------
function crownBaseRadius(theta) {
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const superExp = 2.16;
  const rEll = 1 / Math.pow(
    Math.pow(Math.abs(s) / CAP.rx, superExp) + Math.pow(Math.abs(c) / CAP.rz, superExp),
    1 / superExp
  );
  const frontFactor = Math.max(0, c);
  return rEll + CAP.frontBumpZ * Math.pow(frontFactor, 1.85);
}

function crownHemY(theta) {
  const c = Math.cos(theta);
  const f = smoothstep(0.15, 1.0, c);
  return CAP.hemRiseFront * f;
}

function crownPos(theta, v, withSeams = true) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);

  // Iconic boxy 59FIFTY profile:
  // Front 2 buckram panels have a much higher superellipse exponent (4.65) so they
  // stand tall and structured above the flat brim; rear 4 panels (3.05) curve naturally.
  const frontW = smoothstep(-0.22, 0.92, c);
  const p = lerp(3.05, 4.65, frontW);

  const phi = v * (Math.PI * 0.5);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);

  const rho = cp > 1e-9 ? Math.pow(cp, 2 / p) : 0;
  const eta = sp > 1e-9 ? Math.pow(sp, 2 / p) : 0;

  // Proud structured buckram forehead fullness peaking through the mid-upper front wall,
  // with only minimal backward rake near the very top so the front stands tall and bold
  const buckramBelly = 0.030 * Math.pow(Math.sin(clamp(v * 1.15, 0, 1) * Math.PI), 1.35) * frontW;
  const zShift = buckramBelly - 0.012 * Math.pow(eta, 2.2);

  // Subtle realistic temple/lower-side fullness above the hem
  const sideFullness = 0.010 * Math.sin(Math.min(1, v * 1.35) * Math.PI) * (1 - 0.55 * frontW);

  let rBase = crownBaseRadius(theta) * rho + sideFullness * rho;
  // Front high-crown shoulder lift gives the authentic 59FIFTY tall front-face silhouette
  const frontShoulderLift = 0.020 * frontW * Math.pow(Math.sin(v * Math.PI), 1.15);
  let y = lerp(crownHemY(theta), CAP.height, eta) + frontShoulderLift;

  // Subtle organic fabric tension near lower back/side hem
  if (withSeams && v < 0.45) {
    const backSideW = smoothstep(0.3, -0.4, c);
    const hemZone = Math.sin((v / 0.45) * Math.PI);
    const tension = 0.0016 * Math.sin(theta * 6 + 0.7) + 0.0011 * Math.cos(theta * 11 - 0.4);
    rBase += tension * backSideW * hemZone;
  }

  // Subtle apex dimple right under the squatchee button where the 6 panels gather
  if (v > 0.90) {
    y -= 0.004 * smoothstep(0.90, 1.0, v);
  }

  if (withSeams && v < 0.985) {
    let minD = Infinity;
    for (const sa of SEAM_ANGLES) {
      const d = Math.abs(angDiff(theta, sa));
      if (d < minD) minD = d;
    }
    const apexFade = 1 - smoothstep(0.86, 0.985, v);
    const hemFade = smoothstep(0.0, 0.035, v);
    // Crisp tailored 6-panel seam crease + subtle raised folded-seam allowance ridge
    const valley = -0.0040 * Math.exp(-Math.pow(minD / 0.013, 2)) * apexFade * (0.45 + 0.55 * hemFade);
    const ridge = 0.0013 * Math.exp(-Math.pow((minD - 0.021) / 0.011, 2)) * apexFade * hemFade;
    const midPanel = Math.sin(clamp(minD / (Math.PI / 6), 0, 1) * Math.PI * 0.5);
    const puff = 0.0024 * midPanel * Math.sin(v * Math.PI) * apexFade;
    rBase += valley + ridge + puff;
  }

  const x = s * rBase;
  const z = c * rBase + zShift;
  return [x, y, z];
}

function crownNormal(theta, v, withSeams = true) {
  const dT = 0.0015;
  const dV = 0.0015;
  const v0 = clamp(v - dV, 0, 1);
  const v1 = clamp(v + dV, 0, 1);
  if (v > 0.996) return [0, 1, 0];
  const pT0 = crownPos(theta - dT, v, withSeams);
  const pT1 = crownPos(theta + dT, v, withSeams);
  const pV0 = crownPos(theta, v0, withSeams);
  const pV1 = crownPos(theta, v1, withSeams);
  return norm(cross(sub(pT1, pT0), sub(pV1, pV0)));
}

// ---------------------------------------------------------------------------
// Mesh Builder Utility
// ---------------------------------------------------------------------------
class MeshBuilder {
  constructor(name, materialName) {
    this.name = name;
    this.materialName = materialName;
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.indices = [];
  }

  addVertex(p, n, uv) {
    const idx = this.positions.length / 3;
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(uv[0], uv[1]);
    return idx;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  addQuad(a, b, c, d) {
    this.indices.push(a, b, c, a, c, d);
  }

  computeSmoothNormals() {
    const nVerts = this.positions.length / 3;
    const acc = new Float64Array(nVerts * 3);
    for (let i = 0; i < this.indices.length; i += 3) {
      const ia = this.indices[i] * 3;
      const ib = this.indices[i + 1] * 3;
      const ic = this.indices[i + 2] * 3;
      const ax = this.positions[ia], ay = this.positions[ia + 1], az = this.positions[ia + 2];
      const bx = this.positions[ib], by = this.positions[ib + 1], bz = this.positions[ib + 2];
      const cx = this.positions[ic], cy = this.positions[ic + 1], cz = this.positions[ic + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      acc[ia] += nx; acc[ia + 1] += ny; acc[ia + 2] += nz;
      acc[ib] += nx; acc[ib + 1] += ny; acc[ib + 2] += nz;
      acc[ic] += nx; acc[ic + 1] += ny; acc[ic + 2] += nz;
    }
    for (let i = 0; i < nVerts; i++) {
      const k = i * 3;
      const l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]);
      if (l > 1e-12) {
        this.normals[k] = acc[k] / l;
        this.normals[k + 1] = acc[k + 1] / l;
        this.normals[k + 2] = acc[k + 2] / l;
      } else {
        const l0 = Math.hypot(this.normals[k], this.normals[k + 1], this.normals[k + 2]);
        if (l0 > 1e-12) {
          this.normals[k] /= l0;
          this.normals[k + 1] /= l0;
          this.normals[k + 2] /= l0;
        } else {
          this.normals[k] = 0; this.normals[k + 1] = 1; this.normals[k + 2] = 0;
        }
      }
    }
  }

  normalizeNormals() {
    for (let i = 0; i < this.normals.length; i += 3) {
      const l = Math.hypot(this.normals[i], this.normals[i + 1], this.normals[i + 2]);
      if (l > 1e-12) {
        this.normals[i] /= l;
        this.normals[i + 1] /= l;
        this.normals[i + 2] /= l;
      } else {
        this.normals[i] = 0; this.normals[i + 1] = 1; this.normals[i + 2] = 0;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Fine beaded lockstitch tube helper
// ---------------------------------------------------------------------------
function addStitchTube(mesh, pts, {
  baseRadius = 0.00105,
  beadAmp = 0.00055,
  stitchLen = 0.017,
  lift = 0.00065,
  sides = 5,
} = {}) {
  if (pts.length < 2) return;

  const sArr = [0];
  for (let i = 1; i < pts.length; i++) {
    sArr.push(sArr[i - 1] + len(sub(pts[i].p, pts[i - 1].p)));
  }
  const totalLen = sArr[sArr.length - 1];
  if (totalLen < 1e-5) return;

  const step = stitchLen / 3.5;
  const nSteps = Math.max(4, Math.round(totalLen / step));
  const rings = [];

  for (let i = 0; i <= nSteps; i++) {
    const sTarget = (i / nSteps) * totalLen;
    let seg = 0;
    while (seg < sArr.length - 2 && sArr[seg + 1] < sTarget) seg++;
    const segLen = sArr[seg + 1] - sArr[seg];
    const t = segLen > 1e-9 ? (sTarget - sArr[seg]) / segLen : 0;

    const p = [
      lerp(pts[seg].p[0], pts[seg + 1].p[0], t),
      lerp(pts[seg].p[1], pts[seg + 1].p[1], t),
      lerp(pts[seg].p[2], pts[seg + 1].p[2], t),
    ];
    const n = norm([
      lerp(pts[seg].n[0], pts[seg + 1].n[0], t),
      lerp(pts[seg].n[1], pts[seg + 1].n[1], t),
      lerp(pts[seg].n[2], pts[seg + 1].n[2], t),
    ]);

    const pPrev = seg > 0 || t > 0 ? pts[seg].p : pts[0].p;
    const pNext = seg < pts.length - 1 ? pts[seg + 1].p : pts[pts.length - 1].p;
    const tan = norm(sub(pNext, pPrev));
    const binorm = norm(cross(n, tan));
    const orthoN = norm(cross(tan, binorm));

    const phase = (sTarget / stitchLen) * Math.PI;
    const bead = Math.pow(Math.abs(Math.sin(phase)), 0.8);
    const endTaper = smoothstep(0, stitchLen * 0.6, sTarget) * smoothstep(0, stitchLen * 0.6, totalLen - sTarget);
    const rad = (baseRadius + beadAmp * bead) * (0.45 + 0.55 * endTaper);
    const center = add(p, scale(orthoN, lift * (0.35 + 0.65 * bead)));

    const ring = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const dir = add(scale(binorm, Math.cos(ang)), scale(orthoN, Math.sin(ang)));
      ring.push(mesh.addVertex(add(center, scale(dir, rad)), norm(dir), [sTarget * 4, k / sides]));
    }
    rings.push(ring);
  }

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i], r1 = rings[i + 1];
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      mesh.addQuad(r0[k], r0[k1], r1[k1], r1[k]);
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Build 6 Crown Panels (crown_panel_1 .. crown_panel_6)
// ---------------------------------------------------------------------------
function buildCrownPanels() {
  const panelRanges = [
    [0, Math.PI / 3],
    [-Math.PI / 3, 0],
    [-2 * Math.PI / 3, -Math.PI / 3],
    [-Math.PI, -2 * Math.PI / 3],
    [2 * Math.PI / 3, Math.PI],
    [Math.PI / 3, 2 * Math.PI / 3],
  ];

  const nU = 40;
  const nV = 48;
  const hemWrapSteps = 4;

  const uSamples = [];
  for (let i = 0; i <= nU; i++) {
    const t = i / nU;
    const clustered = 0.5 - 0.5 * Math.cos(t * Math.PI);
    uSamples.push(lerp(t, clustered, 0.38));
  }

  const vSamples = [];
  for (let j = 0; j <= nV; j++) vSamples.push(j / nV);

  const meshes = [];

  for (let pi = 0; pi < 6; pi++) {
    const name = `crown_panel_${pi + 1}`;
    const [t0, t1] = panelRanges[pi];
    const mesh = new MeshBuilder(name, name);

    const tMid = (t0 + t1) * 0.5;
    const vArc = [0];
    for (let j = 1; j <= nV; j++) {
      vArc.push(vArc[j - 1] + len(sub(crownPos(tMid, vSamples[j], false), crownPos(tMid, vSamples[j - 1], false))));
    }

    const totalRows = hemWrapSteps + nV + 1;
    const grid = [];

    for (let row = 0; row < totalRows; row++) {
      const rowIdx = [];
      const isTuck = row < hemWrapSteps;
      const j = isTuck ? 0 : row - hemWrapSteps;
      const v = isTuck ? 0 : vSamples[j];

      const ptsRow = [];
      for (let i = 0; i <= nU; i++) {
        const theta = lerp(t0, t1, uSamples[i]);
        let p = crownPos(theta, v, true);
        if (isTuck) {
          const f = (hemWrapSteps - row) / hemWrapSteps;
          const nOut = crownNormal(theta, 0, true);
          const tuckR = 0.0115;
          const ang = f * Math.PI;
          p = [
            p[0] - nOut[0] * tuckR * (1 - Math.cos(ang)),
            p[1] - tuckR * Math.sin(ang) * 0.65,
            p[2] - nOut[2] * tuckR * (1 - Math.cos(ang)),
          ];
        }
        ptsRow.push({theta, p});
      }

      const uArc = [0];
      for (let i = 1; i <= nU; i++) {
        uArc.push(uArc[i - 1] + len(sub(ptsRow[i].p, ptsRow[i - 1].p)));
      }
      const halfW = uArc[nU] * 0.5;
      const vCoord = isTuck
        ? -0.02 * ((hemWrapSteps - row) / hemWrapSteps)
        : vArc[j] * CAP.uvScale;

      for (let i = 0; i <= nU; i++) {
        const uCoord = 0.5 + (uArc[i] - halfW) * CAP.uvScale;
        const nApprox = crownNormal(ptsRow[i].theta, v, true);
        rowIdx.push(mesh.addVertex(ptsRow[i].p, nApprox, [uCoord, vCoord]));
      }
      grid.push(rowIdx);
    }

    for (let r = 0; r < totalRows - 1; r++) {
      for (let i = 0; i < nU; i++) {
        const a = grid[r][i], b = grid[r][i + 1], c = grid[r + 1][i + 1], d = grid[r + 1][i];
        if (r === totalRows - 2) mesh.addTri(a, b, c);
        else mesh.addQuad(a, b, c, d);
      }
    }

    mesh.computeSmoothNormals();
    meshes.push(mesh);
  }

  return meshes;
}

// ---------------------------------------------------------------------------
// 2. Fine Crown Topstitching (twin-needle seam lines + sweatband anchor hem stitch)
// ---------------------------------------------------------------------------
function buildCrownStitching() {
  const mesh = new MeshBuilder('crown_stitching', 'crown_stitching');

  // Tight, fine twin-needle topstitching flanking each of the 6 meridian seams
  const seamOffsetRad = 0.0155;
  const nPts = 46;

  for (const sa of SEAM_ANGLES) {
    for (const side of [-1, 1]) {
      const pts = [];
      for (let j = 0; j <= nPts; j++) {
        const v = lerp(0.012, 0.90, j / nPts);
        const rEst = Math.max(0.14, Math.cos(v * Math.PI * 0.5));
        const dTheta = (seamOffsetRad / Math.pow(rEst, 0.68)) * side;
        const theta = sa + dTheta;
        pts.push({p: crownPos(theta, v, true), n: crownNormal(theta, v, true)});
      }
      addStitchTube(mesh, pts, {
        baseRadius: 0.0010,
        beadAmp: 0.0005,
        stitchLen: 0.017,
        lift: 0.00065,
        sides: 5,
      });
    }
  }

  // Crisp horizontal sweatband-anchor stitch around the entire lower circumference
  const hemPts = [];
  const nHem = 160;
  for (let i = 0; i <= nHem; i++) {
    const theta = -Math.PI + (i / nHem) * Math.PI * 2;
    hemPts.push({p: crownPos(theta, 0.022, true), n: crownNormal(theta, 0.022, true)});
  }
  addStitchTube(mesh, hemPts, {
    baseRadius: 0.00095,
    beadAmp: 0.00048,
    stitchLen: 0.018,
    lift: 0.00065,
    sides: 5,
  });

  mesh.computeSmoothNormals();
  return mesh;
}

// ---------------------------------------------------------------------------
// 3. Flat Stiff Visor Assembly (brim, brim_edge, underbrim, 8-row parallel stitching)
// ---------------------------------------------------------------------------
function brimInnerPoint(u) {
  const theta = u * CAP.brimHalfAng;
  const p = crownPos(theta, 0.008, false);
  const n = crownNormal(theta, 0.008, false);
  return [p[0] - n[0] * 0.022, p[1], p[2] - n[2] * 0.022];
}

function brimOuterPoint(u) {
  const cornerL = brimInnerPoint(-1);
  const cornerR = brimInnerPoint(1);
  const zCorner = (cornerL[2] + cornerR[2]) * 0.5;
  const xCorner = cornerR[0];

  const frontCrown = crownPos(0, 0.008, false);
  const zTip = frontCrown[2] + CAP.brimLength;

  const phi = u * Math.PI * 0.5;
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);

  const sgn = Math.sign(sp);
  const absS = Math.abs(sp);
  // Broad, authentic square-rounded New Era 59FIFTY flat-bill contour emerging cleanly from the temples
  const xArc = sgn * CAP.brimMaxHalfW * Math.pow(absS, 0.72);
  const cornerBlend = Math.pow(absS, 5.5);
  const x = lerp(xArc, sgn * xCorner, cornerBlend);
  const z = zCorner + (zTip - zCorner) * Math.pow(Math.max(0, cp), 0.70);

  return [x, 0, z];
}

// Single source of truth for visor Y height at any world (x, z) point
function brimHeightAtXZ(x, z, isTop) {
  const uEst = clamp(x / CAP.brimMaxHalfW, -1, 1);
  const pIn = brimInnerPoint(uEst);
  const pOut = brimOuterPoint(uEst);
  const dz = Math.max(0.05, pOut[2] - pIn[2]);
  const sEst = clamp((z - pIn[2]) / dz, 0, 1);

  // Align bottom of visor flush with the lower crown hem for a clean 59FIFTY profile
  const yJoin = pIn[1] + CAP.brimThick * 0.5 + 0.001;
  const yCenter = yJoin + CAP.brimPitch * sEst + CAP.brimCamber * (uEst * uEst) * sEst;
  const cornerTaper = 1 - smoothstep(0.90, 1.0, Math.abs(uEst));
  const halfT = CAP.brimThick * 0.5 * (0.30 + 0.70 * cornerTaper);
  return isTop ? yCenter + halfT : yCenter - halfT;
}

function brimSurfacePoint(u, s, isTop) {
  const pIn = brimInnerPoint(u);
  const pOut = brimOuterPoint(u);
  const x = lerp(pIn[0], pOut[0], s);
  const z = lerp(pIn[2], pOut[2], s);
  return [x, brimHeightAtXZ(x, z, isTop), z];
}

function buildBrimAssembly() {
  const brim = new MeshBuilder('brim', 'brim');
  const underbrim = new MeshBuilder('underbrim', 'underbrim');
  const brimEdge = new MeshBuilder('brim_edge', 'brim_edge');
  const brimStitch = new MeshBuilder('brim_stitching', 'brim_stitching');
  const underStitch = new MeshBuilder('underbrim_stitching', 'underbrim_stitching');

  const nU = 76;
  const nS = 26;

  const topGrid = [];
  const botGrid = [];
  for (let j = 0; j <= nS; j++) {
    const s = j / nS;
    const tRow = [];
    const bRow = [];
    for (let i = 0; i <= nU; i++) {
      const u = -1 + (2 * i) / nU;
      const pt = brimSurfacePoint(u, s, true);
      const pb = brimSurfacePoint(u, s, false);
      const uvT = [0.5 + pt[0] * CAP.uvScale, pt[2] * CAP.uvScale];
      const uvB = [0.5 + pb[0] * CAP.uvScale, pb[2] * CAP.uvScale];
      tRow.push(brim.addVertex(pt, [0, 1, 0], uvT));
      bRow.push(underbrim.addVertex(pb, [0, -1, 0], uvB));
    }
    topGrid.push(tRow);
    botGrid.push(bRow);
  }

  for (let j = 0; j < nS; j++) {
    for (let i = 0; i < nU; i++) {
      const a = topGrid[j][i], b = topGrid[j][i + 1], c = topGrid[j + 1][i + 1], d = topGrid[j + 1][i];
      brim.addQuad(a, d, c, b);
    }
  }
  for (let j = 0; j < nS; j++) {
    for (let i = 0; i < nU; i++) {
      const a = botGrid[j][i], b = botGrid[j][i + 1], c = botGrid[j + 1][i + 1], d = botGrid[j + 1][i];
      underbrim.addQuad(a, b, c, d);
    }
  }

  // Rounded edge fold (brim_edge) wrapping cleanly slightly onto the undervisor rim
  const nArc = 12;
  const edgeGrid = [];
  const edgePtsTop = [];
  const edgePtsBot = [];
  for (let i = 0; i <= nU; i++) {
    const u = -1 + (2 * i) / nU;
    edgePtsTop.push(brimSurfacePoint(u, 1, true));
    edgePtsBot.push(brimSurfacePoint(u, 1, false));
  }

  const edgeArc = [0];
  for (let i = 1; i <= nU; i++) {
    edgeArc.push(edgeArc[i - 1] + len(sub(edgePtsTop[i], edgePtsTop[i - 1])));
  }

  for (let k = 0; k <= nArc; k++) {
    const ang = (k / nArc) * Math.PI;
    const row = [];
    for (let i = 0; i <= nU; i++) {
      const pt = edgePtsTop[i];
      const pb = edgePtsBot[i];
      const mid = scale(add(pt, pb), 0.5);
      const halfT = (pt[1] - pb[1]) * 0.5;

      const pPrev = edgePtsTop[Math.max(0, i - 1)];
      const pNext = edgePtsTop[Math.min(nU, i + 1)];
      const tan = norm([pNext[0] - pPrev[0], 0, pNext[2] - pPrev[2]]);
      const outDir = [-tan[2], 0, tan[0]];

      const radOut = halfT + CAP.brimBulge;
      const p = [
        mid[0] + outDir[0] * Math.sin(ang) * radOut,
        mid[1] + Math.cos(ang) * halfT,
        mid[2] + outDir[2] * Math.sin(ang) * radOut,
      ];
      const n = norm([outDir[0] * Math.sin(ang), Math.cos(ang), outDir[2] * Math.sin(ang)]);
      row.push(brimEdge.addVertex(p, n, [edgeArc[i] * CAP.uvScale, (k / nArc) * 0.08]));
    }
    edgeGrid.push(row);
  }

  for (let k = 0; k < nArc; k++) {
    for (let i = 0; i < nU; i++) {
      const a = edgeGrid[k][i], b = edgeGrid[k][i + 1], c = edgeGrid[k + 1][i + 1], d = edgeGrid[k + 1][i];
      brimEdge.addQuad(a, d, c, b);
    }
  }

  // 8 true parallel-offset concentric rows of fine brim & underbrim stitching
  const nSample = 148;
  const outerXZ = [];
  const inwardNormals = [];
  for (let i = 0; i <= nSample; i++) outerXZ.push(brimOuterPoint(-1 + (2 * i) / nSample));
  for (let i = 0; i <= nSample; i++) {
    const pPrev = outerXZ[Math.max(0, i - 1)];
    const pNext = outerXZ[Math.min(nSample, i + 1)];
    const tan = norm([pNext[0] - pPrev[0], 0, pNext[2] - pPrev[2]]);
    inwardNormals.push([tan[2], 0, -tan[0]]);
  }

  const firstInset = 0.030;
  const rowSpacing = 0.043;

  for (let r = 0; r < CAP.brimRows; r++) {
    const d = firstInset + r * rowSpacing;
    const topPts = [];
    const botPts = [];

    for (let i = 0; i <= nSample; i++) {
      const ox = outerXZ[i][0] + inwardNormals[i][0] * d;
      const oz = outerXZ[i][2] + inwardNormals[i][2] * d;
      const th = Math.atan2(ox, oz);
      if (Math.abs(th) > CAP.brimHalfAng) continue;
      if (Math.hypot(ox, oz) < crownBaseRadius(th) + 0.006) continue;

      topPts.push({p: [ox, brimHeightAtXZ(ox, oz, true), oz], n: [0, 1, 0]});
      botPts.push({p: [ox, brimHeightAtXZ(ox, oz, false), oz], n: [0, -1, 0]});
    }

    if (topPts.length >= 4) {
      addStitchTube(brimStitch, topPts, {
        baseRadius: 0.00105,
        beadAmp: 0.00055,
        stitchLen: 0.018,
        lift: 0.00065,
        sides: 5,
      });
      addStitchTube(underStitch, botPts, {
        baseRadius: 0.00105,
        beadAmp: 0.00055,
        stitchLen: 0.018,
        lift: 0.00065,
        sides: 5,
      });
    }
  }

  brim.computeSmoothNormals();
  underbrim.computeSmoothNormals();
  brimEdge.computeSmoothNormals();
  brimStitch.computeSmoothNormals();
  underStitch.computeSmoothNormals();

  return [brim, brimEdge, underbrim, brimStitch, underStitch];
}

// ---------------------------------------------------------------------------
// 4. Low-Profile Fabric-Covered Squatchee Button (button)
// ---------------------------------------------------------------------------
function buildButton() {
  const mesh = new MeshBuilder('button', 'button');
  const apex = crownPos(0, 1, true);
  const cx = apex[0], cy = apex[1] - 0.005, cz = apex[2];

  const profile = [];
  const nProf = 16;
  for (let j = 0; j <= nProf; j++) {
    const t = j / nProf;
    let r, y;
    if (t < 0.22) {
      const f = t / 0.22;
      r = lerp(CAP.buttonR * 0.85, CAP.buttonR, smoothstep(0, 1, f));
      y = lerp(0.0, CAP.buttonH * 0.36, f);
    } else {
      const f = (t - 0.22) / 0.78;
      const ang = f * Math.PI * 0.5;
      r = CAP.buttonR * Math.cos(ang);
      y = CAP.buttonH * (0.36 + 0.64 * Math.pow(Math.sin(ang), 0.72));
    }
    profile.push([r, y]);
  }

  const nSeg = 36;
  const grid = [];
  for (let j = 0; j <= nProf; j++) {
    const [r, yOff] = profile[j];
    const row = [];
    for (let i = 0; i <= nSeg; i++) {
      const ang = (i / nSeg) * Math.PI * 2;
      const px = cx + Math.sin(ang) * r;
      const py = cy + yOff;
      const pz = cz + Math.cos(ang) * r;
      const uv = [0.5 + Math.sin(ang) * r * CAP.uvScale * 2.5, 0.5 + Math.cos(ang) * r * CAP.uvScale * 2.5];
      row.push(mesh.addVertex([px, py, pz], [0, 1, 0], uv));
    }
    grid.push(row);
  }

  for (let j = 0; j < nProf; j++) {
    for (let i = 0; i < nSeg; i++) {
      const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
      if (j === nProf - 1) mesh.addTri(a, b, c);
      else mesh.addQuad(a, b, c, d);
    }
  }

  mesh.computeSmoothNormals();
  return mesh;
}

// ---------------------------------------------------------------------------
// 5. Six Compact Embroidered Eyelets (eyelets) + Dark Vent Holes (sweatband)
// ---------------------------------------------------------------------------
function buildEyelets(darkMesh) {
  const mesh = new MeshBuilder('eyelets', 'eyelets');
  const eyeAngles = [30, -30, -90, -150, 150, 90].map(d => d * Math.PI / 180);

  const nMajor = 36;
  const nMinor = 12;
  const rMid = (CAP.eyeletROut + CAP.eyeletRIn) * 0.5;
  const rTube = (CAP.eyeletROut - CAP.eyeletRIn) * 0.5;

  for (const theta of eyeAngles) {
    const center = crownPos(theta, CAP.eyeletV, true);
    const nOut = crownNormal(theta, CAP.eyeletV, true);

    const tRight = norm(cross([0, 1, 0], nOut));
    const tUp = norm(cross(nOut, tRight));

    const ringGrid = [];
    for (let i = 0; i <= nMajor; i++) {
      const u = (i / nMajor) * Math.PI * 2;
      const radDir = add(scale(tRight, Math.cos(u)), scale(tUp, Math.sin(u)));
      // 32 crisp radial satin embroidery stitch ridges around each eyelet
      const stitchRidge = 1 + 0.11 * Math.sin(u * 32);

      const row = [];
      for (let j = 0; j <= nMinor; j++) {
        const v = (j / nMinor) * Math.PI * 2;
        const cv = Math.cos(v), sv = Math.sin(v);
        const rLocal = rMid + rTube * cv;
        const hLocal = rTube * 0.65 * sv * stitchRidge + 0.0016;
        const curveDrop = -0.003 * (rLocal / CAP.eyeletROut) * (rLocal / CAP.eyeletROut);

        const p = add(add(center, scale(radDir, rLocal)), scale(nOut, hLocal + curveDrop));
        const n = norm(add(scale(radDir, cv), scale(nOut, sv)));
        row.push(mesh.addVertex(p, n, [i / nMajor, j / nMinor]));
      }
      ringGrid.push(row);
    }

    for (let i = 0; i < nMajor; i++) {
      for (let j = 0; j < nMinor; j++) {
        const a = ringGrid[i][j], b = ringGrid[i][j + 1], c = ringGrid[i + 1][j + 1], d = ringGrid[i + 1][j];
        mesh.addQuad(a, d, c, b);
      }
    }

    // Crisp dark vent puncture hole seated inside the raised embroidered eyelet ring
    const ventCenter = add(center, scale(nOut, 0.0012));
    const cIdx = darkMesh.addVertex(ventCenter, nOut, [0.5, 0.5]);
    const rimIdx = [];
    const rVent = CAP.eyeletRIn * 1.12;
    for (let i = 0; i <= 20; i++) {
      const u = (i / 20) * Math.PI * 2;
      const radDir = add(scale(tRight, Math.cos(u)), scale(tUp, Math.sin(u)));
      rimIdx.push(darkMesh.addVertex(add(ventCenter, scale(radDir, rVent)), nOut, [0.5 + 0.04 * Math.cos(u), 0.5 + 0.04 * Math.sin(u)]));
    }
    for (let i = 0; i < 20; i++) darkMesh.addTri(cIdx, rimIdx[i], rimIdx[i + 1]);
  }

  mesh.computeSmoothNormals();
  return mesh;
}

// ---------------------------------------------------------------------------
// 6. Interior Crown Lining (crown_lining) & Sweatband + 6 Interior Seam Tapes (sweatband)
// ---------------------------------------------------------------------------
function buildInterior() {
  const lining = new MeshBuilder('crown_lining', 'crown_lining');
  const sweatband = new MeshBuilder('sweatband', 'sweatband');

  const nU = 96;
  const nVLin = 28;
  const nVSweat = 16;

  // Inner crown lining shell
  const linGrid = [];
  for (let j = 0; j <= nVLin; j++) {
    const v = lerp(CAP.sweatHeightV - 0.02, 1.0, j / nVLin);
    const row = [];
    for (let i = 0; i <= nU; i++) {
      const theta = -Math.PI + (i / nU) * Math.PI * 2;
      const pOut = crownPos(theta, v, false);
      const nOut = crownNormal(theta, v, false);
      const pIn = sub(pOut, scale(nOut, CAP.liningOffset));
      row.push(lining.addVertex(pIn, scale(nOut, -1), [(i / nU) * 3.0, v * 1.2]));
    }
    linGrid.push(row);
  }
  for (let j = 0; j < nVLin; j++) {
    for (let i = 0; i < nU; i++) {
      const a = linGrid[j][i], b = linGrid[j][i + 1], c = linGrid[j + 1][i + 1], d = linGrid[j + 1][i];
      if (j === nVLin - 1) lining.addTri(a, c, b);
      else lining.addQuad(a, d, c, b);
    }
  }

  // Full 360° inner sweatband with top return lip
  const sweatRows = nVSweat + 3;
  const sweatGrid = [];
  for (let j = 0; j <= sweatRows; j++) {
    let v, inset;
    if (j <= nVSweat) {
      const f = j / nVSweat;
      v = lerp(0.0, CAP.sweatHeightV, f);
      inset = CAP.sweatOffset + 0.002 * Math.sin(f * Math.PI);
    } else {
      const f = (j - nVSweat) / 3;
      v = CAP.sweatHeightV + 0.005 * Math.sin(f * Math.PI * 0.5);
      inset = lerp(CAP.sweatOffset, CAP.liningOffset - 0.002, f);
    }

    const row = [];
    for (let i = 0; i <= nU; i++) {
      const theta = -Math.PI + (i / nU) * Math.PI * 2;
      const pOut = crownPos(theta, v, false);
      const nOut = crownNormal(theta, v, false);
      const pIn = sub(pOut, scale(nOut, inset));
      if (j === 0) pIn[1] -= 0.004;
      row.push(sweatband.addVertex(pIn, scale(nOut, -1), [(i / nU) * 3.8, (j / sweatRows) * 0.35]));
    }
    sweatGrid.push(row);
  }
  for (let j = 0; j < sweatRows; j++) {
    for (let i = 0; i < nU; i++) {
      const a = sweatGrid[j][i], b = sweatGrid[j][i + 1], c = sweatGrid[j + 1][i + 1], d = sweatGrid[j + 1][i];
      sweatband.addQuad(a, d, c, b);
    }
  }

  // Authentic 6 interior seam tapes running from sweatband all the way to the apex hub
  const tapeHalfWidth = 0.024;
  const nTapeV = 28;
  for (const sa of SEAM_ANGLES) {
    const tapeGrid = [];
    for (let j = 0; j <= nTapeV; j++) {
      const v = lerp(CAP.sweatHeightV - 0.01, 0.995, j / nTapeV);
      const pCenter = crownPos(sa, v, false);
      const nOut = crownNormal(sa, v, false);
      const nIn = scale(nOut, -1);
      const tSide = norm(cross([0, 1, 0], nOut));
      const base = sub(pCenter, scale(nOut, CAP.liningOffset + 0.0052));
      const wScale = 1 - 0.30 * smoothstep(0.80, 0.995, v);
      const pL = sub(base, scale(tSide, tapeHalfWidth * wScale));
      const pR = add(base, scale(tSide, tapeHalfWidth * wScale));
      tapeGrid.push([
        sweatband.addVertex(pL, nIn, [0, v]),
        sweatband.addVertex(pR, nIn, [0.1, v]),
      ]);
    }
    for (let j = 0; j < nTapeV; j++) {
      const a = tapeGrid[j][0], b = tapeGrid[j][1], c = tapeGrid[j + 1][1], d = tapeGrid[j + 1][0];
      sweatband.addQuad(a, d, c, b);
    }
  }

  // Interior apex backing hub where the 6 seam tapes converge under the top button
  const apexIn = sub(crownPos(0, 1.0, false), [0, CAP.liningOffset + 0.006, 0]);
  const hubC = sweatband.addVertex(apexIn, [0, -1, 0], [0.5, 0.5]);
  const hubRim = [];
  const hubR = 0.045;
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    hubRim.push(sweatband.addVertex([apexIn[0] + Math.sin(a) * hubR, apexIn[1] - 0.001, apexIn[2] + Math.cos(a) * hubR], [0, -1, 0], [0.5 + 0.05 * Math.sin(a), 0.5 + 0.05 * Math.cos(a)]));
  }
  for (let i = 0; i < 24; i++) sweatband.addTri(hubC, hubRim[i + 1], hubRim[i]);

  lining.computeSmoothNormals();
  sweatband.computeSmoothNormals();
  return {lining, sweatband};
}

// ---------------------------------------------------------------------------
// 7. Assemble glTF 2.0 Materials (with Embedded Twill Normal Map) & Write GLB
// ---------------------------------------------------------------------------
const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hexToLinear = hex => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
    1.0,
  ];
};
const shadeLinear = (rgba, s) => [rgba[0] * s, rgba[1] * s, rgba[2] * s, 1.0];

// Signature Cap Studio stock colourway: Varsity Navy Wool crown + Kelly Green visor, undervisor & squatchee button
const COL_CROWN = hexToLinear('#1c2538');
const COL_BRIM = hexToLinear('#1f5940');
const COL_UNDERBRIM = hexToLinear('#1b4f39');
const COL_BUTTON = hexToLinear('#1f5940');
const COL_EYELETS = hexToLinear('#161e2e');
const COL_LINING = hexToLinear('#1c2028');
const COL_SWEAT = hexToLinear('#131418');

const MATERIAL_DEFS = [
  {name: 'crown_panel_1', color: COL_CROWN, rough: 0.90, twill: true, extras: {group: 'crown'}},
  {name: 'crown_panel_2', color: COL_CROWN, rough: 0.90, twill: true, extras: {group: 'crown'}},
  {name: 'crown_panel_3', color: COL_CROWN, rough: 0.90, twill: true, extras: {group: 'crown'}},
  {name: 'crown_panel_4', color: COL_CROWN, rough: 0.90, twill: true, extras: {group: 'crown'}},
  {name: 'crown_panel_5', color: COL_CROWN, rough: 0.90, twill: true, extras: {group: 'crown'}},
  {name: 'crown_panel_6', color: COL_CROWN, rough: 0.90, twill: true, extras: {group: 'crown'}},
  {name: 'crown_stitching', color: shadeLinear(COL_CROWN, 0.82), rough: 0.72, twill: false, extras: {group: 'crown', shade: 0.82}},
  {name: 'brim', color: COL_BRIM, rough: 0.89, twill: true, extras: {group: 'brim'}},
  {name: 'brim_edge', color: COL_BRIM, rough: 0.89, twill: true, extras: {group: 'brim'}},
  {name: 'brim_stitching', color: shadeLinear(COL_BRIM, 0.82), rough: 0.72, twill: false, extras: {group: 'brim', shade: 0.82}},
  {name: 'underbrim', color: COL_UNDERBRIM, rough: 0.91, twill: true, extras: {group: 'underbrim'}},
  {name: 'underbrim_stitching', color: shadeLinear(COL_UNDERBRIM, 0.82), rough: 0.72, twill: false, extras: {group: 'underbrim', shade: 0.82}},
  {name: 'button', color: COL_BUTTON, rough: 0.90, twill: true},
  {name: 'eyelets', color: COL_EYELETS, rough: 0.76, twill: false},
  {name: 'crown_lining', color: COL_LINING, rough: 0.94, twill: true},
  {name: 'sweatband', color: COL_SWEAT, rough: 0.92, twill: true},
];

function writeGLB(meshes, outPath) {
  const matIndex = new Map(MATERIAL_DEFS.map((m, i) => [m.name, i]));
  const twillPng = generateTwillNormalPNG(512, 28, 2.25);

  const gltf = {
    asset: {version: '2.0', generator: 'Model-Studio tools/cap-fitted/build.mjs'},
    extensionsUsed: ['KHR_texture_transform'],
    scene: 0,
    scenes: [{name: 'FittedCap', nodes: []}],
    nodes: [],
    meshes: [],
    samplers: [{magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497}],
    images: [],
    textures: [{sampler: 0, source: 0}],
    materials: MATERIAL_DEFS.map(m => {
      const mat = {
        name: m.name,
        pbrMetallicRoughness: {
          baseColorFactor: m.color,
          roughnessFactor: m.rough,
          metallicFactor: 0,
        },
      };
      if (m.twill) {
        mat.normalTexture = {
          index: 0,
          scale: 1.15,
          extensions: {KHR_texture_transform: {scale: [4.2, 4.2]}},
        };
      }
      if (m.extras) mat.extras = m.extras;
      return mat;
    }),
    accessors: [],
    bufferViews: [],
    buffers: [{byteLength: 0}],
  };

  const binChunks = [];
  let byteOffset = 0;

  function appendBufferView(typedArray, target) {
    const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    const bvIdx = gltf.bufferViews.length;
    const bv = {buffer: 0, byteOffset, byteLength: bytes.byteLength};
    if (target) bv.target = target;
    gltf.bufferViews.push(bv);
    binChunks.push(bytes);
    if (pad) binChunks.push(new Uint8Array(pad));
    byteOffset += bytes.byteLength + pad;
    return bvIdx;
  }

  // Embed lossless twill normal map PNG in BIN chunk
  const imgBv = appendBufferView(twillPng, undefined);
  gltf.images.push({name: 'twill_normal', bufferView: imgBv, mimeType: 'image/png'});

  for (const m of meshes) {
    m.normalizeNormals();

    const posArr = new Float32Array(m.positions);
    const normArr = new Float32Array(m.normals);
    const uvArr = new Float32Array(m.uvs);
    const vCount = posArr.length / 3;
    const useU32 = vCount > 65535;
    const idxArr = useU32 ? new Uint32Array(m.indices) : new Uint16Array(m.indices);

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < posArr.length; i += 3) {
      for (let c = 0; c < 3; c++) {
        if (posArr[i + c] < min[c]) min[c] = posArr[i + c];
        if (posArr[i + c] > max[c]) max[c] = posArr[i + c];
      }
    }

    const posAcc = gltf.accessors.length;
    gltf.accessors.push({bufferView: appendBufferView(posArr, 34962), componentType: 5126, count: vCount, type: 'VEC3', min, max});

    const normAcc = gltf.accessors.length;
    gltf.accessors.push({bufferView: appendBufferView(normArr, 34962), componentType: 5126, count: vCount, type: 'VEC3'});

    const uvAcc = gltf.accessors.length;
    gltf.accessors.push({bufferView: appendBufferView(uvArr, 34962), componentType: 5126, count: vCount, type: 'VEC2'});

    const idxAcc = gltf.accessors.length;
    gltf.accessors.push({bufferView: appendBufferView(idxArr, 34963), componentType: useU32 ? 5125 : 5123, count: idxArr.length, type: 'SCALAR'});

    const meshIdx = gltf.meshes.length;
    gltf.meshes.push({
      name: m.name,
      primitives: [{
        attributes: {POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc},
        indices: idxAcc,
        material: matIndex.get(m.materialName),
      }],
    });

    const nodeIdx = gltf.nodes.length;
    gltf.nodes.push({name: m.name, mesh: meshIdx});
    gltf.scenes[0].nodes.push(nodeIdx);
  }

  gltf.buffers[0].byteLength = byteOffset;

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  const jsonChunkLen = jsonBytes.byteLength + jsonPad;
  const totalLen = 12 + 8 + jsonChunkLen + 8 + byteOffset;

  const glb = new Uint8Array(totalLen);
  const dv = new DataView(glb.buffer);

  dv.setUint32(0, 0x46546C67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);

  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4E4F534A, true);
  glb.set(jsonBytes, 20);
  glb.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonChunkLen);

  const binOff = 20 + jsonChunkLen;
  dv.setUint32(binOff, byteOffset, true);
  dv.setUint32(binOff + 4, 0x004E4942, true);
  let p = binOff + 8;
  for (const chunk of binChunks) { glb.set(chunk, p); p += chunk.byteLength; }

  mkdirSync(dirname(outPath), {recursive: true});
  writeFileSync(outPath, glb);

  const totalVerts = meshes.reduce((s, m) => s + m.positions.length / 3, 0);
  const totalTris = meshes.reduce((s, m) => s + m.indices.length / 3, 0);
  console.log(`Wrote ${outPath} (${(glb.byteLength / 1048576).toFixed(2)} MB, ${meshes.length} parts, ${totalVerts} verts, ${totalTris} tris, twill PNG ${(twillPng.byteLength / 1024).toFixed(1)} KB)`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
const crownPanels = buildCrownPanels();
const crownStitch = buildCrownStitching();
const brimParts = buildBrimAssembly();
const button = buildButton();
const {lining, sweatband} = buildInterior();
const eyelets = buildEyelets(sweatband);
sweatband.computeSmoothNormals();

writeGLB([
  ...crownPanels,
  crownStitch,
  ...brimParts,
  button,
  eyelets,
  lining,
  sweatband,
], OUT_PATH);
