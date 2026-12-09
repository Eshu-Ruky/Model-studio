// Re-split the 9FORTY crown/brim junction.
// usage: node fixbrim.mjs in.glb out.glb [--dry]
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';

const [,, src, out, flag] = process.argv;
const DRY = flag === '--dry';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const root = doc.getRoot();
const meshBy = Object.fromEntries(root.listMeshes().map(m => [m.getName(), m]));
const CROWN = [1, 2, 3, 4, 5].map(i => 'crown_panel_' + i);

// ---------- read geometry ----------
function read(name){
  const prim = meshBy[name].listPrimitives()[0];
  const attrs = {};
  for (const s of prim.listSemantics()){ const a = prim.getAttribute(s); attrs[s] = {arr: a.getArray(), size: a.getElementSize(), type: a.getArray().constructor, norm: a.getNormalized()}; }
  const idx = Array.from(prim.getIndices().getArray());
  const P = attrs.POSITION.arr, nT = idx.length / 3;
  const cen = new Float32Array(nT * 3), nrm = new Float32Array(nT * 3);
  for (let t = 0; t < nT; t++){
    const [a, b, c] = [idx[3*t], idx[3*t+1], idx[3*t+2]];
    const ax = P[3*a], ay = P[3*a+1], az = P[3*a+2], bx = P[3*b]-ax, by = P[3*b+1]-ay, bz = P[3*b+2]-az, cx = P[3*c]-ax, cy = P[3*c+1]-ay, cz = P[3*c+2]-az;
    cen[3*t] = (ax + P[3*b] + P[3*c]) / 3; cen[3*t+1] = (ay + P[3*b+1] + P[3*c+1]) / 3; cen[3*t+2] = (az + P[3*b+2] + P[3*c+2]) / 3;
    let nx = by*cz - bz*cy, ny = bz*cx - bx*cz, nz = bx*cy - by*cx; const l = Math.hypot(nx, ny, nz) || 1;
    nrm[3*t] = nx/l; nrm[3*t+1] = ny/l; nrm[3*t+2] = nz/l;
  }
  return {name, prim, attrs, idx, nT, cen, nrm};
}

// ---------- spatial grid for nearest-point queries ----------
class Grid {
  constructor(h, dims){ this.h = h; this.dims = dims; this.m = new Map(); }
  key(p){ return this.dims.map(d => Math.floor(p[d] / this.h)).join(','); }
  add(p, id){ const k = this.key(p); let b = this.m.get(k); if (!b) this.m.set(k, b = []); b.push([p, id]); }
  nearest(p, r){
    const c = this.dims.map(d => Math.floor(p[d] / this.h)), R = Math.ceil(r / this.h);
    let best = null, bd = r * r;
    const rec = (i, cell) => {
      if (i === c.length){ const b = this.m.get(cell.join(',')); if (b) for (const [q, id] of b){ let s = 0; for (const d of this.dims) s += (q[d] - p[d]) ** 2; if (s <= bd){ bd = s; best = id; } } return; }
      for (let o = -R; o <= R; o++) rec(i + 1, [...cell, c[i] + o]);
    };
    rec(0, []); return best;
  }
}
const pt = (arr, i) => [arr[3*i], arr[3*i+1], arr[3*i+2]];

const M = Object.fromEntries([...CROWN, 'brim', 'underbrim'].map(n => [n, read(n)]));

// A) brim triangles that are not over the visor (no underbrim beneath them in plan view) belong to the crown
const underXZ = new Grid(0.01, [0, 2]);
for (let t = 0; t < M.underbrim.nT; t++) underXZ.add(pt(M.underbrim.cen, t), t);
const brimToCrown = new Set();
for (let t = 0; t < M.brim.nT; t++) if (underXZ.nearest(pt(M.brim.cen, t), 0.025) === null) brimToCrown.add(t);

// B) crown triangles lying on the visor top belong to the brim
const brimKept = new Grid(0.01, [0, 1, 2]);
for (let t = 0; t < M.brim.nT; t++) if (!brimToCrown.has(t)) brimKept.add(pt(M.brim.cen, t), t);
const crownToBrim = Object.fromEntries(CROWN.map(n => [n, new Set()]));
for (const n of CROWN){
  const g = M[n];
  for (let t = 0; t < g.nT; t++){
    const p = pt(g.cen, t), j = brimKept.nearest(p, 0.012);
    if (j === null) continue;
    const dot = Math.abs(g.nrm[3*t]*M.brim.nrm[3*j] + g.nrm[3*t+1]*M.brim.nrm[3*j+1] + g.nrm[3*t+2]*M.brim.nrm[3*j+2]);
    if (dot > 0.7 && Math.abs(g.nrm[3*t+1]) > 0.5 && underXZ.nearest(p, 0.02) !== null) crownToBrim[n].add(t);
  }
}

// C) underbrim triangles facing up and touching the brim top poke through it: give them to the brim
const underToBrim = new Set();
for (let t = 0; t < M.underbrim.nT; t++){
  if (M.underbrim.nrm[3*t+1] < 0.3) continue;
  if (brimKept.nearest(pt(M.underbrim.cen, t), 0.012) !== null) underToBrim.add(t);
}

// D) fit the visor's top surface as a height field y = f(x, z) and sort the seam by height
function fitSurface(xs, zs, ys, deg){
  const terms = []; for (let i = 0; i <= deg; i++) for (let j = 0; j <= deg - i; j++) terms.push([i, j]);
  const n = terms.length, A = Array.from({length: n}, () => new Float64Array(n)), b = new Float64Array(n);
  for (let k = 0; k < xs.length; k++){
    const f = terms.map(([i, j]) => xs[k] ** i * zs[k] ** j);
    for (let r = 0; r < n; r++){ b[r] += f[r] * ys[k]; for (let c = 0; c < n; c++) A[r][c] += f[r] * f[c]; }
  }
  for (let r = 0; r < n; r++) A[r][r] += 1e-9;
  for (let c = 0; c < n; c++){ // gaussian elimination
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = 0; r < n; r++) if (r !== c){ const k = A[r][c] / A[c][c]; for (let q = c; q < n; q++) A[r][q] -= k * A[c][q]; b[r] -= k * b[c]; }
  }
  const w = b.map((v, i) => v / A[i][i]);
  return (x, z) => terms.reduce((s, [i, j], k) => s + w[k] * x ** i * z ** j, 0);
}
{
  const xs = [], zs = [], ys = [];
  for (let t = 0; t < M.brim.nT; t++) if (!brimToCrown.has(t) && M.brim.nrm[3*t+1] > 0.6){ xs.push(M.brim.cen[3*t]); zs.push(M.brim.cen[3*t+2]); ys.push(M.brim.cen[3*t+1]); }
  var visorY = fitSurface(xs, zs, ys, 5);
  let e = 0; for (let k = 0; k < xs.length; k++) e = Math.max(e, Math.abs(visorY(xs[k], zs[k]) - ys[k]));
  console.log('visor fit from', xs.length, 'tris, max error', e.toFixed(4));
}
// local visor height: median height of upward-facing brim triangles nearby (poly fit as fallback)
const flatXZ = new Grid(0.01, [0, 2]);
for (let t = 0; t < M.brim.nT; t++) if (!brimToCrown.has(t) && M.brim.nrm[3*t+1] > 0.6) flatXZ.add(pt(M.brim.cen, t), M.brim.cen[3*t+1]);
function localY(x, z){
  const ys = [], r = 0.02, c = [Math.floor(x / 0.01), Math.floor(z / 0.01)];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++){ const bkt = flatXZ.m.get((c[0]+i) + ',' + (c[1]+j)); if (bkt) for (const [q, y] of bkt) if ((q[0]-x)**2 + (q[2]-z)**2 < r*r) ys.push(y); }
  if (ys.length < 3) return visorY(x, z);
  ys.sort((p, q) => p - q); return ys[ys.length >> 1];
}
const above = (g, t) => g.cen[3*t+1] - localY(g.cen[3*t], g.cen[3*t+2]);
const ABOVE = +(process.env.ABOVE ?? 0.006);
const underToCrown = new Set();
const crownNear = new Grid(0.02, [0, 1, 2]);
for (const n of CROWN) for (let t = 0; t < M[n].nT; t++) crownNear.add(pt(M[n].cen, t), 1);
const NEAR = +(process.env.NEAR ?? 0.035);
const nearCrown = (g, t) => crownNear.nearest(pt(g.cen, t), NEAR) !== null;
for (let t = 0; t < M.brim.nT; t++) if (!brimToCrown.has(t) && above(M.brim, t) > ABOVE && nearCrown(M.brim, t) && Math.abs(M.brim.nrm[3*t+1]) < 0.55) brimToCrown.add(t);
for (const n of CROWN) for (let t = 0; t < M[n].nT; t++){
  const p = pt(M[n].cen, t);
  if (!crownToBrim[n].has(t) && underXZ.nearest(p, 0.015) !== null && above(M[n], t) < 0.004 && M[n].nrm[3*t+1] > 0.3) crownToBrim[n].add(t);
}
for (let t = 0; t < M.underbrim.nT; t++){
  const h = above(M.underbrim, t);
  if (h > ABOVE && nearCrown(M.underbrim, t)){ underToBrim.delete(t); underToCrown.add(t); }
  else if (h > -0.004 && M.underbrim.nrm[3*t+1] > -0.3) underToBrim.add(t);
}

// which crown panel receives each brim triangle: the panel with the nearest crown triangle
const crownGrid = new Grid(0.02, [0, 1, 2]);
for (const n of CROWN) for (let t = 0; t < M[n].nT; t++) if (!crownToBrim[n].has(t)) crownGrid.add(pt(M[n].cen, t), n);
const brimTarget = new Map();
let far = 0;
for (const t of brimToCrown){ const n = crownGrid.nearest(pt(M.brim.cen, t), 0.2); if (n) brimTarget.set(t, n); else far++; }
const underTarget = new Map();
for (const t of underToCrown){ const n = crownGrid.nearest(pt(M.underbrim.cen, t), 0.2); if (n) underTarget.set(t, n); }
console.log('underbrim -> crown:', underTarget.size);

console.log('brim -> crown:', brimToCrown.size, 'tris (no panel found for', far, ')');
for (const n of CROWN) console.log(`${n} -> brim: ${crownToBrim[n].size}; receives ${[...brimTarget.values()].filter(x => x === n).length}`);
console.log('underbrim -> brim:', underToBrim.size);
if (DRY) process.exit(0);

// E) junction curve: brim triangles touching the crown, binned by angle around the crown centre
const kc = new Grid(0.01, [0, 1, 2]);
for (const n of CROWN) for (let t = 0; t < M[n].nT; t++) if (!crownToBrim[n].has(t)) kc.add(pt(M[n].cen, t), n);
const CZ = -0.22, BINS = 160, bins = Array.from({length: BINS}, () => []);
const phiOf = (x, z) => Math.atan2(x, z - CZ);
for (let t = 0; t < M.brim.nT; t++){
  if (brimToCrown.has(t)) continue;
  const p = pt(M.brim.cen, t);
  if (kc.nearest(p, +(process.env.JR ?? 0.02)) === null) continue;
  const phi = phiOf(p[0], p[2]); const b = Math.floor((phi + Math.PI) / (2 * Math.PI) * BINS);
  bins[b].push(p);
}
const med = a => { a = [...a].sort((p, q) => p - q); return a[a.length >> 1]; };
let curve = [];
for (let b = 0; b < BINS; b++) if (bins[b].length >= 6){
  const P = bins[b]; const phi = (b + 0.5) / BINS * 2 * Math.PI - Math.PI;
  // radius from crown centre and height, robust medians; height = top of the band
  const r = med(P.map(p => Math.hypot(p[0], p[2] - CZ))), y = med(P.map(p => p[1]));
  curve.push({phi, r, y, n: P.length});
}
// fill gaps between the first and last seam bins by interpolation
{
  const have = new Map(curve.map(c => [Math.round((c.phi + Math.PI) / (2 * Math.PI) * BINS - 0.5), c]));
  const ks = [...have.keys()].sort((p, q) => p - q), full = [];
  for (let k = ks[0]; k <= ks.at(-1); k++){
    if (have.has(k)){ full.push(have.get(k)); continue; }
    const lo = ks.filter(q => q < k).at(-1), hi = ks.find(q => q > k), f = (k - lo) / (hi - lo), A = have.get(lo), B = have.get(hi);
    full.push({phi: (k + 0.5) / BINS * 2 * Math.PI - Math.PI, r: A.r + f * (B.r - A.r), y: A.y + f * (B.y - A.y), n: 0});
  }
  curve = full;
}
for (let pass = 0; pass < 4; pass++) curve = curve.map((c, i) => { const w = curve.slice(Math.max(0, i - 2), i + 3); return {...c, r: w.reduce((s, q) => s + q.r, 0) / w.length, y: w.reduce((s, q) => s + q.y, 0) / w.length}; });
console.log('seam curve bins:', curve.length, 'phi', curve[0].phi.toFixed(2), '..', curve.at(-1).phi.toFixed(2));
// brim triangles above the seam line, close to it, belong to the crown fold
{
  const at = phi => { if (phi < curve[0].phi || phi > curve.at(-1).phi) return null; let i = curve.findIndex(c => c.phi >= phi); if (i <= 0) return curve[0]; const A = curve[i-1], B = curve[i], f = (phi - A.phi) / (B.phi - A.phi); return {r: A.r + f * (B.r - A.r), y: A.y + f * (B.y - A.y)}; };
  let k = 0;
  for (let t = 0; t < M.brim.nT; t++){
    if (brimToCrown.has(t)) continue;
    const p = pt(M.brim.cen, t), c = at(phiOf(p[0], p[2])); if (!c) continue;
    const r = Math.hypot(p[0], p[2] - CZ);
    if (Math.abs(r - c.r) < 0.03 && p[1] > c.y + +(process.env.SEAM_UP ?? 0.003)){ const n = crownGrid.nearest(p, 0.2); if (n){ brimToCrown.add(t); brimTarget.set(t, n); k++; } }
  }
  console.log('brim above seam -> crown:', k);
  // crown triangles above the seam line stay in the crown
  let u = 0;
  for (const n of CROWN) for (const t of [...crownToBrim[n]]){
    const p = pt(M[n].cen, t), c = at(phiOf(p[0], p[2])); if (!c) continue;
    if (Math.abs(Math.hypot(p[0], p[2] - CZ) - c.r) < 0.04 && p[1] > c.y - +(process.env.KEEP_DN ?? 0.002)){ crownToBrim[n].delete(t); u++; }
  }
  console.log('crown kept above seam:', u);
}
const WELT_R = +(process.env.WELT_R ?? 0.009), WELT_UP = +(process.env.WELT_UP ?? 0.004), SEG = 12;
const welt = {}; // panel -> {pos:[], nrm:[], idx:[]}
{
  const ring = [];
  // finer curve, and a taper so the roll runs out into the crown instead of ending in a blunt cap
  { const f = []; for (let i = 0; i + 1 < curve.length; i++) for (let k = 0; k < 4; k++){ const t = k / 4, A = curve[i], B = curve[i+1]; f.push({phi: A.phi + t * (B.phi - A.phi), r: A.r + t * (B.r - A.r), y: A.y + t * (B.y - A.y)}); } f.push(curve.at(-1)); curve = f; }
  const TAPER = +(process.env.TAPER ?? 0.06), p0 = curve[0].phi, p1 = curve.at(-1).phi;
  for (const c of curve){
    const dEnd = Math.min(c.phi - p0, p1 - c.phi) * c.r, tt = Math.min(1, dEnd / TAPER), sc = tt * tt * (3 - 2 * tt);
    const WR = WELT_R * Math.max(sc, 0.02);
    const cx = c.r * Math.sin(c.phi), cz = CZ + c.r * Math.cos(c.phi), cy = c.y + WELT_UP * sc - WELT_R * (1 - sc);
    const out = [Math.sin(c.phi), 0, Math.cos(c.phi)];
    // flattened tube: wider along the crown, thinner outward
    const pts = [];
    for (let k = 0; k < SEG; k++){
      const a = k / SEG * 2 * Math.PI, u = Math.cos(a) * WR * 0.75, v = Math.sin(a) * WR;
      pts.push({p: [cx + out[0] * u, cy + v, cz + out[2] * u], n: [out[0] * Math.cos(a), Math.sin(a), out[2] * Math.cos(a)]});
    }
    ring.push({pts, c: [cx, cy, cz]});
  }
  for (let i = 0; i < ring.length - 1; i++){
    const mid = ring[i].c.map((v, k) => (v + ring[i+1].c[k]) / 2);
    const panel = kc.nearest(mid, 0.1) ?? 'crown_panel_4';
    const W = welt[panel] ??= {pos: [], nrm: [], idx: []};
    const base = W.pos.length / 3;
    for (const r of [ring[i], ring[i+1]]) for (const q of r.pts){ W.pos.push(...q.p); W.nrm.push(...q.n); }
    for (let k = 0; k < SEG; k++){ const a = base + k, b = base + (k + 1) % SEG, c = base + SEG + k, d = base + SEG + (k + 1) % SEG; W.idx.push(a, c, b, b, c, d); }
  }
  // end caps
  for (const [r, panel] of [[ring[0], kc.nearest(ring[0].c, 0.1)], [ring.at(-1), kc.nearest(ring.at(-1).c, 0.1)]]){
    const W = welt[panel ?? 'crown_panel_4'] ??= {pos: [], nrm: [], idx: []};
    const base = W.pos.length / 3; W.pos.push(...r.c); W.nrm.push(0, 1, 0);
    for (const q of r.pts){ W.pos.push(...q.p); W.nrm.push(...q.n); }
    for (let k = 0; k < SEG; k++) W.idx.push(base, base + 1 + k, base + 1 + (k + 1) % SEG);
  }
  for (const [n, W] of Object.entries(welt)) console.log('welt', n, W.idx.length / 3, 'tris');
}

// ---------- rebuild primitives ----------
// Every target keeps its own vertices; moved triangles carry position/normal/colour,
// and take texture coordinates from the nearest vertex of the part they join.
const vgrid = {};
function vertGrid(n){
  if (vgrid[n]) return vgrid[n];
  const g = new Grid(0.01, [0, 1, 2]), P = M[n].attrs.POSITION.arr;
  for (let v = 0; v < P.length / 3; v++) g.add(pt(P, v), v);
  return vgrid[n] = g;
}
const plan = Object.fromEntries(Object.keys(M).map(n => [n, {keep: [], add: []}]));
const moved = {brim: brimToCrown, underbrim: new Set([...underToBrim, ...underTarget.keys()]), ...crownToBrim};
for (const n of Object.keys(M)) for (let t = 0; t < M[n].nT; t++) if (!moved[n]?.has(t)) plan[n].keep.push(t);
for (const t of brimToCrown) if (brimTarget.has(t)) plan[brimTarget.get(t)].add.push(['brim', t]); else plan.brim.keep.push(t);
for (const n of CROWN) for (const t of crownToBrim[n]) plan.brim.add.push([n, t]);
for (const t of underToBrim) plan.brim.add.push(['underbrim', t]);
for (const [t, n] of underTarget) plan[n].add.push(['underbrim', t]);

for (const n of Object.keys(M)){
  const g = M[n], {keep, add} = plan[n];
  const sem = Object.keys(g.attrs), outA = Object.fromEntries(sem.map(s => [s, []])), outI = [];
  const remap = new Map();
  const push = (src, v, from) => {
    for (const s of sem){
      const A = g.attrs[s];
      if (src === g || (M[src.name].attrs[s] && !s.startsWith('TEXCOORD'))){
        const S = src.attrs[s]; for (let k = 0; k < A.size; k++) outA[s].push(S.arr[v * S.size + k]);
      } else {
        // texture coordinates (or a missing attribute) from the nearest own vertex
        const near = vertGrid(n).nearest(pt(src.attrs.POSITION.arr, v), 0.08) ?? 0;
        for (let k = 0; k < A.size; k++) outA[s].push(A.arr[near * A.size + k]);
      }
    }
    return outA.POSITION.length / 3 - 1;
  };
  for (const t of keep) for (let k = 0; k < 3; k++){ const v = g.idx[3*t+k]; if (!remap.has(v)) remap.set(v, push(g, v)); outI.push(remap.get(v)); }
  const remapX = new Map();
  for (const [sn, t] of add) for (let k = 0; k < 3; k++){
    const v = M[sn].idx[3*t+k], key = sn + ':' + v;
    if (!remapX.has(key)) remapX.set(key, push(M[sn], v)); outI.push(remapX.get(key));
  }
  if (welt[n]){
    const W = welt[n], base = outA.POSITION.length / 3;
    for (let v = 0; v < W.pos.length / 3; v++){
      const p = W.pos.slice(3*v, 3*v+3), near = vertGrid(n).nearest(p, 0.08) ?? 0;
      for (const s of sem){
        const A = g.attrs[s];
        if (s === 'POSITION') outA[s].push(...p);
        else if (s === 'NORMAL') outA[s].push(...W.nrm.slice(3*v, 3*v+3));
        else for (let k = 0; k < A.size; k++) outA[s].push(A.arr[near * A.size + k]);
      }
    }
    for (const i of W.idx) outI.push(base + i);
  }
  for (const s of sem){
    const A = g.attrs[s], acc = g.prim.getAttribute(s);
    acc.setArray(new A.type(outA[s]));
  }
  const nV = outA.POSITION.length / 3;
  g.prim.getIndices().setArray(nV > 65535 ? new Uint32Array(outI) : new Uint16Array(outI));
  console.log(n, 'tris', g.nT, '->', outI.length / 3);
}
await io.write(out, doc);
console.log('wrote', out);
