#!/usr/bin/env node
// Procedural 6-panel structured flat-brim fitted cap generator -> models/cap-fitted.glb
// Zero external dependencies. Outputs a full-quality, uncompressed glTF 2.0 GLB with
// unit-length outward normals, clean TEXCOORD_0 on every part, and Model Studio material extras.

import {writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, '../../models/cap-fitted.glb');

// ---------------------------------------------------------------------------
// Vector math helpers
// ---------------------------------------------------------------------------
const v3 = (x, y, z) => [x, y, z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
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
// Cap Master Dimensions (1 unit ≈ 150 mm; +Y up, +Z front, -X viewer-left)
// ---------------------------------------------------------------------------
const CAP = {
  rx: 0.592,           // half-width (left-right, X) ~88.8 mm
  rz: 0.672,           // half-depth (front-back, Z) ~100.8 mm
  height: 0.775,       // authentic 59FIFTY structured high-crown height ~116 mm
  frontBumpZ: 0.020,   // structured buckram forehead fullness
  hemRiseFront: 0.008, // subtle ergonomic hem rise at front brim join
  brimHalfAng: 61.0 * Math.PI / 180, // brim attachment half-angle (~±61°, wraps just past ±60° seams)
  brimLength: 0.468,   // classic 59FIFTY visor protrusion (~70 mm)
  brimMaxHalfW: 0.586, // matches crown width cleanly without bucket-hat flare
  brimThick: 0.026,    // stiff visor core thickness (~3.9 mm)
  brimPitch: -0.010,   // crisp flat-bill stance (almost level, ~1.2° pitch)
  brimCamber: -0.006,  // near-flat iconic 59FIFTY bill
  brimBulge: 0.0020,   // rounded fabric edge fold fullness
  brimRows: 8,         // 8 concentric parallel stitch rows top & bottom
  liningOffset: 0.018, // interior lining inward offset
  sweatOffset: 0.024,  // interior sweatband inward offset
  sweatHeightV: 0.27,  // sweatband vertical span (~33 mm)
  buttonR: 0.056,      // squatchee button radius (~8.4 mm -> 16.8 mm dia)
  buttonH: 0.036,      // squatchee button dome height (~5.4 mm)
  eyeletV: 0.675,      // authentic 59FIFTY eyelet height (above front logo & side patch)
  eyeletROut: 0.033,   // eyelet outer radius (~5.0 mm)
  eyeletRIn: 0.015,    // eyelet inner vent radius (~2.25 mm)
  uvScale: 1.0,        // uniform world-units per UV unit
};

// 6 seam angles in radians (0 = front +Z, -pi/2 = viewer-left -X, +pi/2 = viewer-right +X, ±pi = back -Z)
const SEAM_ANGLES = [0, 1, 2, 3, -2, -1].map(k => k * Math.PI / 3);

// Shortest signed angular distance between two angles in [-pi, pi]
function angDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ---------------------------------------------------------------------------
// Crown parametric surface: crownPos(theta, v, includeSeams)
//   theta in [-pi, pi]: 0 = +Z front, -pi/2 = -X viewer-left, +pi/2 = +X viewer-right
//   v in [0, 1]: 0 = bottom hem, 1 = top apex under button
// ---------------------------------------------------------------------------
function crownBaseRadius(theta) {
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  // Subtle superellipse oval + slightly fuller structured forehead
  const superExp = 2.08;
  const rEll = 1 / Math.pow(
    Math.pow(Math.abs(s) / CAP.rx, superExp) + Math.pow(Math.abs(c) / CAP.rz, superExp),
    1 / superExp
  );
  // Slight forehead fullness in front, gentle taper at the back temples
  const frontFactor = Math.max(0, c);
  return rEll + CAP.frontBumpZ * Math.pow(frontFactor, 2.2);
}

function crownHemY(theta) {
  const c = Math.cos(theta);
  // Smooth subtle rise at the front where the brim attaches, level around sides & back
  const f = smoothstep(0.15, 1.0, c);
  return CAP.hemRiseFront * f;
}

function crownPos(theta, v, withSeams = true) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);

  // Superellipse profile exponent: iconic boxy-yet-smooth 59FIFTY structured front buckram,
  // steeper lower walls & broader upper shoulder than a rounded dad hat
  const frontW = smoothstep(-0.25, 1.0, c);
  const p = lerp(2.45, 3.05, frontW);

  // Parameterize along superellipse angle phi in [0, pi/2]
  const phi = v * (Math.PI * 0.5);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);

  // Superellipse (rho, eta): vertical tangent at hem (v=0), horizontal tangent at apex (v=1)
  const rho = cp > 1e-9 ? Math.pow(cp, 2 / p) : 0;
  const eta = sp > 1e-9 ? Math.pow(sp, 2 / p) : 0;

  // Subtle front buckram rake (leans gently back ~4-5 deg so the front reads crisp and structured)
  const zShift = -0.032 * Math.pow(eta, 1.35) * (1 - 0.35 * eta);

  let rBase = crownBaseRadius(theta) * rho;
  let y = lerp(crownHemY(theta), CAP.height, eta);

  // Subtle apex dimple right under the squatchee button
  if (v > 0.90) {
    y -= 0.008 * smoothstep(0.90, 1.0, v);
  }

  if (withSeams && v < 0.985) {
    // Distance to nearest of the 6 meridian seams
    let minD = Infinity;
    for (const sa of SEAM_ANGLES) {
      const d = Math.abs(angDiff(theta, sa));
      if (d < minD) minD = d;
    }
    // Seam fade near apex (where seams meet under button)
    const apexFade = 1 - smoothstep(0.88, 0.985, v);
    const hemFade = smoothstep(0.0, 0.04, v);
    // Crisp inward seam valley (~0.9 deg half-width, 0.0042 deep)
    const valley = -0.0042 * Math.exp(-Math.pow(minD / 0.017, 2)) * apexFade * (0.4 + 0.6 * hemFade);
    // Very subtle panel fullness mid-panel
    const midPanel = Math.sin(clamp(minD / (Math.PI / 6), 0, 1) * Math.PI * 0.5);
    const puff = 0.0025 * midPanel * Math.sin(v * Math.PI) * apexFade;
    rBase += valley + puff;
  }

  const x = s * rBase;
  const z = c * rBase + zShift;
  return [x, y, z];
}

// Numerical outward unit normal on the crown surface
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
  const dPdT = sub(pT1, pT0);
  const dPdV = sub(pV1, pV0);
  // theta increases from +Z (0) toward +X (+pi/2); v increases upward (+Y).
  // dPdT points roughly (+X at front), dPdV points roughly (+Y).
  // dPdV x dPdT points (+Y x +X = -Z)? Wait: (+Y) x (+X) = -Z! So dPdT x dPdV = (+X) x (+Y) = +Z (outward)!
  return norm(cross(dPdT, dPdV));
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

  // Recompute smooth area-weighted unit normals from geometry (guaranteed outward if winding is CCW)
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

  // Ensure every normal is strictly unit length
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
// Stitch tube helper: builds a beaded/dashed thread tube along a 3D polyline
//   pts: array of { p: [x,y,z], n: [nx,ny,nz] }
// ---------------------------------------------------------------------------
function addStitchTube(mesh, pts, {
  baseRadius = 0.0017,
  beadAmp = 0.0009,
  stitchLen = 0.022,
  lift = 0.0010,
  sides = 5,
} = {}) {
  if (pts.length < 2) return;

  // Compute cumulative arc length
  const sArr = [0];
  for (let i = 1; i < pts.length; i++) {
    sArr.push(sArr[i - 1] + len(sub(pts[i].p, pts[i - 1].p)));
  }
  const totalLen = sArr[sArr.length - 1];
  if (totalLen < 1e-5) return;

  // Resample at ~3 samples per stitch for crisp beaded thread relief
  const step = stitchLen / 4;
  const nSteps = Math.max(4, Math.round(totalLen / step));
  const rings = [];

  for (let i = 0; i <= nSteps; i++) {
    const sTarget = (i / nSteps) * totalLen;
    // Find segment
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

    // Tangent along polyline
    const pPrev = seg > 0 || t > 0 ? pts[seg].p : pts[0].p;
    const pNext = seg < pts.length - 1 ? pts[seg + 1].p : pts[pts.length - 1].p;
    const tan = norm(sub(pNext, pPrev));
    const binorm = norm(cross(n, tan));
    const orthoN = norm(cross(tan, binorm));

    // Beaded stitch modulation: rises in middle of each stitch, dips slightly at needle holes
    const phase = (sTarget / stitchLen) * Math.PI;
    const bead = Math.pow(Math.abs(Math.sin(phase)), 0.75);
    const endTaper = smoothstep(0, stitchLen * 0.6, sTarget) * smoothstep(0, stitchLen * 0.6, totalLen - sTarget);
    const rad = (baseRadius + beadAmp * bead) * (0.45 + 0.55 * endTaper);
    const center = add(p, scale(orthoN, lift * (0.4 + 0.6 * bead)));

    const ring = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const dir = add(scale(binorm, ca), scale(orthoN, sa));
      const vp = add(center, scale(dir, rad));
      ring.push(mesh.addVertex(vp, norm(dir), [sTarget * 4, k / sides]));
    }
    rings.push(ring);
  }

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i], r1 = rings[i + 1];
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      // Winding check: tan is forward (r0->r1), ang goes binorm -> orthoN (CCW looking from +tan -> outward!)
      mesh.addQuad(r0[k], r0[k1], r1[k1], r1[k]);
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Build 6 Crown Panels (crown_panel_1 .. crown_panel_6)
// ---------------------------------------------------------------------------
function buildCrownPanels() {
  // Panel order:
  // 1: Front-right (0° to +60°)
  // 2: Front-left (-60° to 0°)
  // 3: Left side (-120° to -60°) -- viewer-left side patch panel!
  // 4: Back-left (-180° to -120°)
  // 5: Back-right (+120° to +180°)
  // 6: Right side (+60° to +120°)
  const panelRanges = [
    [0, Math.PI / 3],
    [-Math.PI / 3, 0],
    [-2 * Math.PI / 3, -Math.PI / 3],
    [-Math.PI, -2 * Math.PI / 3],
    [2 * Math.PI / 3, Math.PI],
    [Math.PI / 3, 2 * Math.PI / 3],
  ];

  const nU = 36;
  const nV = 44;
  const hemWrapSteps = 4; // rolled bottom hem tuck meeting the sweatband

  // Non-uniform U spacing: denser near panel edges (seams) for crisp seam valleys
  const uSamples = [];
  for (let i = 0; i <= nU; i++) {
    const t = i / nU;
    // Slight cosine clustering near 0 and 1
    const clustered = 0.5 - 0.5 * Math.cos(t * Math.PI);
    uSamples.push(lerp(t, clustered, 0.35));
  }

  // Non-uniform V spacing: slightly denser near hem and apex
  const vSamples = [];
  for (let j = 0; j <= nV; j++) {
    const t = j / nV;
    vSamples.push(t);
  }

  const meshes = [];

  for (let pi = 0; pi < 6; pi++) {
    const name = `crown_panel_${pi + 1}`;
    const [t0, t1] = panelRanges[pi];
    const mesh = new MeshBuilder(name, name);

    // Precompute vertical arc-length along panel center for clean, undistorted UVs
    const tMid = (t0 + t1) * 0.5;
    const vArc = [0];
    for (let j = 1; j <= nV; j++) {
      vArc.push(vArc[j - 1] + len(sub(crownPos(tMid, vSamples[j], false), crownPos(tMid, vSamples[j - 1], false))));
    }

    // Build grid: first hemWrapSteps rows are the rolled hem tuck, then nV+1 outer crown rows
    const totalRows = hemWrapSteps + nV + 1;
    const grid = [];

    for (let row = 0; row < totalRows; row++) {
      const rowIdx = [];
      const isTuck = row < hemWrapSteps;
      const j = isTuck ? 0 : row - hemWrapSteps;
      const v = isTuck ? 0 : vSamples[j];

      // Compute horizontal arc-length at this row for uniform texel density
      const ptsRow = [];
      for (let i = 0; i <= nU; i++) {
        const theta = lerp(t0, t1, uSamples[i]);
        let p = crownPos(theta, v, true);
        if (isTuck) {
          // Smooth semicircular roll from bottom hem inward to meet sweatband
          const f = (hemWrapSteps - row) / hemWrapSteps; // 1 at inner edge -> 0 at hem
          const nOut = crownNormal(theta, 0, true);
          const tuckR = 0.011;
          const ang = f * Math.PI; // 0 = outer, pi/2 = bottom, pi = inner
          p = [
            p[0] - nOut[0] * tuckR * (1 - Math.cos(ang)),
            p[1] - tuckR * Math.sin(ang) * 0.65,
            p[2] - nOut[2] * tuckR * (1 - Math.cos(ang)),
          ];
        }
        ptsRow.push({theta, p});
      }

      // Cumulative horizontal arc length centered at middle of panel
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

    // Triangulate grid (CCW outward: increasing i = increasing theta, increasing row = increasing v)
    for (let r = 0; r < totalRows - 1; r++) {
      for (let i = 0; i < nU; i++) {
        const a = grid[r][i];
        const b = grid[r][i + 1];
        const c = grid[r + 1][i + 1];
        const d = grid[r + 1][i];
        // At apex (last row), avoid degenerate triangles
        if (r === totalRows - 2) {
          mesh.addTri(a, b, c);
        } else {
          mesh.addQuad(a, b, c, d);
        }
      }
    }

    mesh.computeSmoothNormals();
    meshes.push(mesh);
  }

  return meshes;
}

// ---------------------------------------------------------------------------
// 2. Crown Topstitching (crown_stitching: twin-needle flanking each of 6 seams + hem)
// ---------------------------------------------------------------------------
function buildCrownStitching() {
  const mesh = new MeshBuilder('crown_stitching', 'crown_stitching');

  // Twin-needle topstitching flanking each of the 6 meridian seams
  const seamOffsetRad = 0.018; // ~1 deg (~1.6 mm) each side of seam valley
  const nPts = 42;

  for (const sa of SEAM_ANGLES) {
    for (const side of [-1, 1]) {
      const pts = [];
      for (let j = 0; j <= nPts; j++) {
        const v = lerp(0.015, 0.905, j / nPts);
        // Keep physical offset roughly constant as radius shrinks toward apex
        const rEst = Math.max(0.12, Math.cos(v * Math.PI * 0.5));
        const dTheta = (seamOffsetRad / Math.pow(rEst, 0.72)) * side;
        const theta = sa + dTheta;
        const p = crownPos(theta, v, true);
        const n = crownNormal(theta, v, true);
        pts.push({p, n});
      }
      addStitchTube(mesh, pts, {
        baseRadius: 0.0014,
        beadAmp: 0.0007,
        stitchLen: 0.022,
        lift: 0.0011,
        sides: 5,
      });
    }
  }

  // Subtle bottom hem topstitch around the entire 360° lower edge (just above the brim join / hem)
  const hemPts = [];
  const nHem = 144;
  for (let i = 0; i <= nHem; i++) {
    const theta = -Math.PI + (i / nHem) * Math.PI * 2;
    const p = crownPos(theta, 0.028, true);
    const n = crownNormal(theta, 0.028, true);
    hemPts.push({p, n});
  }
  addStitchTube(mesh, hemPts, {
    baseRadius: 0.0013,
    beadAmp: 0.0006,
    stitchLen: 0.024,
    lift: 0.0010,
    sides: 5,
  });

  mesh.computeSmoothNormals();
  return mesh;
}

// ---------------------------------------------------------------------------
// 3. Visor / Brim Geometry (brim, brim_edge, underbrim, brim_stitching, underbrim_stitching)
// ---------------------------------------------------------------------------
function brimInnerPoint(u) {
  // u in [-1, 1] maps to [-brimHalfAng, +brimHalfAng] along the front crown hem
  const theta = u * CAP.brimHalfAng;
  const p = crownPos(theta, 0.012, false);
  const n = crownNormal(theta, 0.012, false);
  // Inset slightly inside the crown so there is zero gap at the brim-crown seam
  return [p[0] - n[0] * 0.016, p[1], p[2] - n[2] * 0.016];
}

function brimOuterPoint(u) {
  // u in [-1, 1]: authentic 59FIFTY flat-bill D-contour emerging smoothly from the temple corners
  const cornerL = brimInnerPoint(-1);
  const cornerR = brimInnerPoint(1);
  const zCorner = (cornerL[2] + cornerR[2]) * 0.5;
  const xCorner = cornerR[0];

  const frontCrown = crownPos(0, 0.012, false);
  const zTip = frontCrown[2] + CAP.brimLength;

  // Smooth contour parameter phi in [-pi/2, +pi/2]
  const phi = u * Math.PI * 0.5;
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);

  const sgn = Math.sign(sp);
  const absS = Math.abs(sp);
  // Generous broad rounded front arc, smoothly narrowing right into the temple corners
  const xArc = sgn * CAP.brimMaxHalfW * Math.pow(absS, 0.78);
  const cornerBlend = Math.pow(absS, 5);
  const x = lerp(xArc, sgn * xCorner, cornerBlend);
  const z = zCorner + (zTip - zCorner) * Math.pow(Math.max(0, cp), 0.76);

  return [x, 0, z];
}

// Single source of truth for visor Y height at any world (x, z) point
function brimHeightAtXZ(x, z, isTop) {
  const uEst = clamp(x / CAP.brimMaxHalfW, -1, 1);
  const pIn = brimInnerPoint(uEst);
  const pOut = brimOuterPoint(uEst);
  const dz = Math.max(0.05, pOut[2] - pIn[2]);
  const sEst = clamp((z - pIn[2]) / dz, 0, 1);

  const yJoin = pIn[1] + 0.006;
  const yCenter = yJoin + CAP.brimPitch * sEst + CAP.brimCamber * (uEst * uEst) * sEst;
  const cornerTaper = 1 - smoothstep(0.90, 1.0, Math.abs(uEst));
  const halfT = CAP.brimThick * 0.5 * (0.28 + 0.72 * cornerTaper);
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

  const nU = 72;
  const nS = 24;

  // Build top (brim) and bottom (underbrim) grids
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

  // Build rounded edge fold (brim_edge) connecting top edge (s=1) to bottom edge (s=1)
  const nArc = 10;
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
      const n = norm([
        outDir[0] * Math.sin(ang),
        Math.cos(ang),
        outDir[2] * Math.sin(ang),
      ]);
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

  // 8 true parallel-offset concentric rows of brim & underbrim stitching
  // Each row is offset inward by a constant physical distance from the outer contour,
  // and clipped cleanly right where it enters the crown shell (zero corner bunching!).
  const nSample = 140;
  const outerXZ = [];
  const inwardNormals = [];
  for (let i = 0; i <= nSample; i++) {
    const u = -1 + (2 * i) / nSample;
    outerXZ.push(brimOuterPoint(u));
  }
  for (let i = 0; i <= nSample; i++) {
    const pPrev = outerXZ[Math.max(0, i - 1)];
    const pNext = outerXZ[Math.min(nSample, i + 1)];
    const tan = norm([pNext[0] - pPrev[0], 0, pNext[2] - pPrev[2]]);
    // Inward normal is opposite of outDir [-tan.z, 0, tan.x] -> [tan.z, 0, -tan.x]
    inwardNormals.push([tan[2], 0, -tan[0]]);
  }

  const firstInset = 0.032; // ~4.8 mm from outer brim edge
  const rowSpacing = 0.041; // ~6.1 mm evenly spaced between each of the 8 rows

  for (let r = 0; r < CAP.brimRows; r++) {
    const d = firstInset + r * rowSpacing;
    const topPts = [];
    const botPts = [];

    for (let i = 0; i <= nSample; i++) {
      const ox = outerXZ[i][0] + inwardNormals[i][0] * d;
      const oz = outerXZ[i][2] + inwardNormals[i][2] * d;
      // Check if this point lies outside the crown hem (plus a tiny 0.004 margin)
      const th = Math.atan2(ox, oz);
      if (Math.abs(th) > CAP.brimHalfAng) continue;
      const rCrown = crownBaseRadius(th);
      const rPt = Math.hypot(ox, oz);
      if (rPt < rCrown + 0.006) continue;

      const yt = brimHeightAtXZ(ox, oz, true);
      const yb = brimHeightAtXZ(ox, oz, false);
      topPts.push({p: [ox, yt, oz], n: [0, 1, 0]});
      botPts.push({p: [ox, yb, oz], n: [0, -1, 0]});
    }

    if (topPts.length >= 4) {
      addStitchTube(brimStitch, topPts, {
        baseRadius: 0.00145,
        beadAmp: 0.00075,
        stitchLen: 0.022,
        lift: 0.0009,
        sides: 5,
      });
      addStitchTube(underStitch, botPts, {
        baseRadius: 0.00145,
        beadAmp: 0.00075,
        stitchLen: 0.022,
        lift: 0.0009,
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
// 4. Top Squatchee Button (button)
// ---------------------------------------------------------------------------
function buildButton() {
  const mesh = new MeshBuilder('button', 'button');
  const apex = crownPos(0, 1, true);
  const cx = apex[0], cy = apex[1] - 0.005, cz = apex[2]; // seated snugly into apex dimple

  // Lathe profile: [radius, yOffset] from tucked base to center dome top
  const profile = [];
  const nProf = 16;
  for (let j = 0; j <= nProf; j++) {
    const t = j / nProf; // 0 = base tucked inside crown, 1 = top center
    let r, y;
    if (t < 0.2) {
      // Slightly tucked underside skirt
      const f = t / 0.2;
      r = lerp(CAP.buttonR * 0.86, CAP.buttonR, smoothstep(0, 1, f));
      y = lerp(0.0, CAP.buttonH * 0.34, f);
    } else {
      // Smooth rounded fabric-covered dome
      const f = (t - 0.2) / 0.8;
      const ang = f * Math.PI * 0.5;
      r = CAP.buttonR * Math.cos(ang);
      y = CAP.buttonH * (0.34 + 0.66 * Math.pow(Math.sin(ang), 0.78));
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

  // Triangulate lathe: ang goes +Z -> +X (same as theta), j goes up (+Y) -> quad (a, b, c, d) is outward!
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
// 5. Six Embroidered Eyelets (eyelets) + recessed vent discs (added to crown_lining)
// ---------------------------------------------------------------------------
function buildEyelets(liningMesh) {
  const mesh = new MeshBuilder('eyelets', 'eyelets');
  // Centered in each of the 6 panels: ±30°, ±90°, ±150°
  const eyeAngles = [30, -30, -90, -150, 150, 90].map(d => d * Math.PI / 180);

  const nMajor = 36; // around the ring
  const nMinor = 12; // around the embroidered tube cross-section
  const rMid = (CAP.eyeletROut + CAP.eyeletRIn) * 0.5;
  const rTube = (CAP.eyeletROut - CAP.eyeletRIn) * 0.5;

  for (const theta of eyeAngles) {
    const center = crownPos(theta, CAP.eyeletV, true);
    const nOut = crownNormal(theta, CAP.eyeletV, true);

    // Local tangent basis on crown surface
    const refUp = [0, 1, 0];
    const tRight = norm(cross(refUp, nOut));
    const tUp = norm(cross(nOut, tRight));

    // Build embroidered torus ring seated snugly on the curved crown surface
    const ringGrid = [];
    for (let i = 0; i <= nMajor; i++) {
      const u = (i / nMajor) * Math.PI * 2;
      const cu = Math.cos(u), su = Math.sin(u);
      const radDir = add(scale(tRight, cu), scale(tUp, su));
      // Subtle radial embroidery stitch ridging (28 stitches around ring)
      const stitchRidge = 1 + 0.08 * Math.sin(u * 28);

      const row = [];
      for (let j = 0; j <= nMinor; j++) {
        const v = (j / nMinor) * Math.PI * 2;
        const cv = Math.cos(v), sv = Math.sin(v);
        const rLocal = rMid + rTube * cv;
        // Slightly flatten height and seat base slightly into crown so it never floats on curvature
        const hLocal = rTube * 0.72 * sv * stitchRidge + 0.002;
        // Conform slightly to crown curvature (curve down at outer radius)
        const curveDrop = -0.004 * (rLocal / CAP.eyeletROut) * (rLocal / CAP.eyeletROut);

        const p = add(
          add(center, scale(radDir, rLocal)),
          scale(nOut, hLocal + curveDrop)
        );
        const n = norm(add(scale(radDir, cv), scale(nOut, sv)));
        row.push(mesh.addVertex(p, n, [i / nMajor, j / nMinor]));
      }
      ringGrid.push(row);
    }

    for (let i = 0; i < nMajor; i++) {
      for (let j = 0; j < nMinor; j++) {
        const a = ringGrid[i][j], b = ringGrid[i][j + 1], c = ringGrid[i + 1][j + 1], d = ringGrid[i + 1][j];
        // Verify outward winding: radDir rotates tRight->tUp (+u), minor goes radDir->nOut (+v)
        // d/du x d/dv points inward on torus? Let's check: at u=0 (tRight), d/du = +tUp.
        // At v=0 (outermost, radDir=+tRight), d/dv = +nOut. (+tUp) x (+nOut) = +tRight (OUTWARD!).
        // So (a, d, c, b) where a=(i,j), d=(i+1,j) (+u), b=(i,j+1) (+v): (d-a) x (b-a) = (+u) x (+v) = outward!
        mesh.addQuad(a, d, c, b);
      }
    }

    // Add a recessed dark vent disc inside the eyelet (assigned to crown_lining)
    const ventCenter = add(center, scale(nOut, -0.001));
    const cIdx = liningMesh.addVertex(ventCenter, nOut, [0.5, 0.5]);
    const rimIdx = [];
    const rVent = CAP.eyeletRIn * 1.18;
    for (let i = 0; i <= 20; i++) {
      const u = (i / 20) * Math.PI * 2;
      const radDir = add(scale(tRight, Math.cos(u)), scale(tUp, Math.sin(u)));
      const p = add(ventCenter, scale(radDir, rVent));
      rimIdx.push(liningMesh.addVertex(p, nOut, [0.5 + 0.05 * Math.cos(u), 0.5 + 0.05 * Math.sin(u)]));
    }
    for (let i = 0; i < 20; i++) {
      // tRight x tUp = nOut (outward) -> CCW in (tRight, tUp) is (cIdx, rim[i], rim[i+1])
      liningMesh.addTri(cIdx, rimIdx[i], rimIdx[i + 1]);
    }
  }

  mesh.computeSmoothNormals();
  return mesh;
}

// ---------------------------------------------------------------------------
// 6. Interior Crown Lining (crown_lining) & Sweatband (sweatband)
// ---------------------------------------------------------------------------
function buildInterior() {
  const lining = new MeshBuilder('crown_lining', 'crown_lining');
  const sweatband = new MeshBuilder('sweatband', 'sweatband');

  const nU = 96;
  const nVLin = 28;
  const nVSweat = 16;

  // --- Crown Lining: inner shell from top of sweatband (v = sweatHeightV - 0.02) to apex (v = 1) ---
  const linGrid = [];
  for (let j = 0; j <= nVLin; j++) {
    const v = lerp(CAP.sweatHeightV - 0.02, 1.0, j / nVLin);
    const row = [];
    for (let i = 0; i <= nU; i++) {
      const theta = -Math.PI + (i / nU) * Math.PI * 2;
      const pOut = crownPos(theta, v, false);
      const nOut = crownNormal(theta, v, false);
      const pIn = sub(pOut, scale(nOut, CAP.liningOffset));
      const nIn = scale(nOut, -1);
      row.push(lining.addVertex(pIn, nIn, [(i / nU) * 3.0, v * 1.2]));
    }
    linGrid.push(row);
  }
  // Inward-facing normals: reverse quad winding compared to outer crown
  for (let j = 0; j < nVLin; j++) {
    for (let i = 0; i < nU; i++) {
      const a = linGrid[j][i], b = linGrid[j][i + 1], c = linGrid[j + 1][i + 1], d = linGrid[j + 1][i];
      if (j === nVLin - 1) lining.addTri(a, c, b);
      else lining.addQuad(a, d, c, b);
    }
  }

  // --- Sweatband: full 360° inner comfort band from hem (v=0) up to sweatHeightV, with top return lip ---
  // Profile rows: 0..nVSweat = inner face up to sweatHeightV, then 3 lip rows returning outward to lining
  const sweatRows = nVSweat + 3;
  const sweatGrid = [];
  for (let j = 0; j <= sweatRows; j++) {
    let v, inset;
    if (j <= nVSweat) {
      const f = j / nVSweat;
      v = lerp(0.0, CAP.sweatHeightV, f);
      // Slight subtle padded comfort-band wave
      const pad = 0.002 * Math.sin(f * Math.PI);
      inset = CAP.sweatOffset + pad;
    } else {
      // Rounded top edge lip returning cleanly to crown_lining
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
      // At bottom (j=0), tuck slightly down to meet the rolled outer hem seamlessly
      if (j === 0) pIn[1] -= 0.004;
      const nIn = scale(nOut, -1);
      row.push(sweatband.addVertex(pIn, nIn, [(i / nU) * 3.8, (j / sweatRows) * 0.35]));
    }
    sweatGrid.push(row);
  }
  for (let j = 0; j < sweatRows; j++) {
    for (let i = 0; i < nU; i++) {
      const a = sweatGrid[j][i], b = sweatGrid[j][i + 1], c = sweatGrid[j + 1][i + 1], d = sweatGrid[j + 1][i];
      sweatband.addQuad(a, d, c, b);
    }
  }

  lining.computeSmoothNormals();
  sweatband.computeSmoothNormals();
  return {lining, sweatband};
}

// ---------------------------------------------------------------------------
// 7. Assemble glTF 2.0 Materials & Uncompressed GLB Writer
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

// Crisp studio-neutral default palette (looks sharp out of the box & recolours cleanly)
const COL_CROWN = hexToLinear('#d6d8dd');
const COL_BRIM = hexToLinear('#d6d8dd');
const COL_UNDERBRIM = hexToLinear('#9ea2aa');
const COL_BUTTON = hexToLinear('#d6d8dd');
const COL_EYELETS = hexToLinear('#d6d8dd');
const COL_LINING = hexToLinear('#2c2f36');
const COL_SWEAT = hexToLinear('#202228');

const MATERIAL_DEFS = [
  {name: 'crown_panel_1', color: COL_CROWN, rough: 0.88, extras: {group: 'crown'}},
  {name: 'crown_panel_2', color: COL_CROWN, rough: 0.88, extras: {group: 'crown'}},
  {name: 'crown_panel_3', color: COL_CROWN, rough: 0.88, extras: {group: 'crown'}},
  {name: 'crown_panel_4', color: COL_CROWN, rough: 0.88, extras: {group: 'crown'}},
  {name: 'crown_panel_5', color: COL_CROWN, rough: 0.88, extras: {group: 'crown'}},
  {name: 'crown_panel_6', color: COL_CROWN, rough: 0.88, extras: {group: 'crown'}},
  {name: 'crown_stitching', color: shadeLinear(COL_CROWN, 0.82), rough: 0.75, extras: {group: 'crown', shade: 0.82}},
  {name: 'brim', color: COL_BRIM, rough: 0.86, extras: {group: 'brim'}},
  {name: 'brim_edge', color: COL_BRIM, rough: 0.86, extras: {group: 'brim'}},
  {name: 'brim_stitching', color: shadeLinear(COL_BRIM, 0.82), rough: 0.75, extras: {group: 'brim', shade: 0.82}},
  {name: 'underbrim', color: COL_UNDERBRIM, rough: 0.88, extras: {group: 'underbrim'}},
  {name: 'underbrim_stitching', color: shadeLinear(COL_UNDERBRIM, 0.82), rough: 0.75, extras: {group: 'underbrim', shade: 0.82}},
  {name: 'button', color: COL_BUTTON, rough: 0.86},
  {name: 'eyelets', color: COL_EYELETS, rough: 0.78},
  {name: 'crown_lining', color: COL_LINING, rough: 0.92},
  {name: 'sweatband', color: COL_SWEAT, rough: 0.90},
];

function writeGLB(meshes, outPath) {
  const matIndex = new Map(MATERIAL_DEFS.map((m, i) => [m.name, i]));

  const gltf = {
    asset: {version: '2.0', generator: 'Model-Studio tools/cap-fitted/build.mjs'},
    scene: 0,
    scenes: [{name: 'FittedCap', nodes: []}],
    nodes: [],
    meshes: [],
    materials: MATERIAL_DEFS.map(m => {
      const mat = {
        name: m.name,
        pbrMetallicRoughness: {
          baseColorFactor: m.color,
          roughnessFactor: m.rough,
          metallicFactor: 0,
        },
      };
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
    gltf.accessors.push({
      bufferView: appendBufferView(posArr, 34962),
      componentType: 5126,
      count: vCount,
      type: 'VEC3',
      min,
      max,
    });

    const normAcc = gltf.accessors.length;
    gltf.accessors.push({
      bufferView: appendBufferView(normArr, 34962),
      componentType: 5126,
      count: vCount,
      type: 'VEC3',
    });

    const uvAcc = gltf.accessors.length;
    gltf.accessors.push({
      bufferView: appendBufferView(uvArr, 34962),
      componentType: 5126,
      count: vCount,
      type: 'VEC2',
    });

    const idxAcc = gltf.accessors.length;
    gltf.accessors.push({
      bufferView: appendBufferView(idxArr, 34963),
      componentType: useU32 ? 5125 : 5123,
      count: idxArr.length,
      type: 'SCALAR',
    });

    const meshIdx = gltf.meshes.length;
    gltf.meshes.push({
      name: m.name,
      primitives: [{
        attributes: {
          POSITION: posAcc,
          NORMAL: normAcc,
          TEXCOORD_0: uvAcc,
        },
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

  // Header
  dv.setUint32(0, 0x46546C67, true); // 'glTF'
  dv.setUint32(4, 2, true);          // version 2
  dv.setUint32(8, totalLen, true);

  // JSON chunk
  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, 0x4E4F534A, true); // 'JSON'
  glb.set(jsonBytes, 20);
  glb.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonChunkLen);

  // BIN chunk
  const binOff = 20 + jsonChunkLen;
  dv.setUint32(binOff, byteOffset, true);
  dv.setUint32(binOff + 4, 0x004E4942, true); // 'BIN\0'
  let p = binOff + 8;
  for (const chunk of binChunks) {
    glb.set(chunk, p);
    p += chunk.byteLength;
  }

  mkdirSync(dirname(outPath), {recursive: true});
  writeFileSync(outPath, glb);

  const totalVerts = meshes.reduce((s, m) => s + m.positions.length / 3, 0);
  const totalTris = meshes.reduce((s, m) => s + m.indices.length / 3, 0);
  console.log(`Wrote ${outPath} (${(glb.byteLength / 1048576).toFixed(2)} MB, ${meshes.length} parts, ${totalVerts} verts, ${totalTris} tris)`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
const crownPanels = buildCrownPanels();
const crownStitch = buildCrownStitching();
const brimParts = buildBrimAssembly();
const button = buildButton();
const {lining, sweatband} = buildInterior();
const eyelets = buildEyelets(lining);
lining.computeSmoothNormals();

const allMeshes = [
  ...crownPanels,
  crownStitch,
  ...brimParts,
  button,
  eyelets,
  lining,
  sweatband,
];

writeGLB(allMeshes, OUT_PATH);
