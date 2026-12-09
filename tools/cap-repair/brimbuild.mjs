// Rebuilds the whole brim as one clean, closed solid in place of the scanned brim, underbrim, edge binding and brim stitching.
//  - outline: one smooth curve r(angle) fitted to the scan's edge line (symmetric), pinned to the crown at both ends
//  - surface: smooth polynomial fit of the scan's brim (keeps its downward curve), constant board thickness
//  - edge: the top fabric folds round the board in a half-round, so top, edge and underside are one continuous surface
//  - stitching: ROWS rows following the edge, top and underside
// Materials keep their names (brim, brim_edge, underbrim, brim_stitching, underbrim_stitching) so the editor's parts don't change.
// usage: node brimbuild.mjs in.glb out.glb
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';

const [,, src, out] = process.argv, env = (k, d) => +(process.env[k] ?? d);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src), root = doc.getRoot();
const meshBy = Object.fromEntries(root.listMeshes().map(m => [m.getName(), m]));
const MM = 0.0068;                                  // ~1 mm in model units
const CZ = -0.22, phiOf = (x, z) => Math.atan2(x, z - CZ), rOf = (x, z) => Math.hypot(x, z - CZ);
const THICK = env('THICK', 0), BULGE = env('BULGE', 1.12), INSET = env('INSET', 0.035), EDGE_SEG = 18;
const ROWS = env('ROWS', 8), D0 = env('D0', 4.5 * MM), DSTEP = env('DSTEP', 6.2 * MM);
const SHADE_V = env('VCOLOR', 0.93);

const add = (a, b) => a.map((x, i) => x + b[i]), sub = (a, b) => a.map((x, i) => x - b[i]), mul = (a, s) => a.map(x => x * s);
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], len = a => Math.hypot(...a), norm = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const posOf = n => meshBy[n].listPrimitives()[0].getAttribute('POSITION').getArray();
const trisOf = n => { const p = meshBy[n].listPrimitives()[0], P = p.getAttribute('POSITION').getArray(), I = p.getIndices().getArray(), T = [];
  for (let t = 0; t < I.length; t += 3){ const v = [0, 1, 2].map(k => [P[3*I[t+k]], P[3*I[t+k]+1], P[3*I[t+k]+2]]); T.push({c: mul(add(add(v[0], v[1]), v[2]), 1/3), n: norm(cross(sub(v[1], v[0]), sub(v[2], v[0])))}); } return T; };

// ---------- crown base radius per angle (outermost crown point near the brim) ----------
const crownPts = []; for (let i = 1; i <= 5; i++){ const Q = posOf('crown_panel_' + i); for (let j = 0; j < Q.length; j += 3) if (Q[j+1] < -0.2) crownPts.push([phiOf(Q[j], Q[j+2]), rOf(Q[j], Q[j+2]), Q[j+1]]); }
const crownBin = new Map(); for (const [f, r] of crownPts){ const k = Math.round(f / 0.01); crownBin.set(k, Math.max(crownBin.get(k) ?? 0, r)); }
const crownRraw = f => { let best = 0; for (let d = -2; d <= 2; d++) best = Math.max(best, crownBin.get(Math.round(f / 0.01) + d) ?? 0); return best; };
// symmetric, smoothed crown radius
const crownR = f => (crownRraw(f) + crownRraw(-f)) / 2;

// ---------- 1. outline in plan ----------
const E = posOf('brim_edge'), eb = new Map();
for (let i = 0; i < E.length; i += 3){ const k = Math.round(phiOf(E[i], E[i+2]) / 0.01); (eb.get(k) ?? eb.set(k, []).get(k)).push([rOf(E[i], E[i+2]), E[i+1]]); }
const edgeR = k => { const a = eb.get(k), b = eb.get(-k); if (!a || !b || a.length < 4 || b.length < 4) return null;
  const m = arr => { const r = arr.map(q => q[0]); return (Math.max(...r) + Math.min(...r)) / 2; }; return (m(a) + m(b)) / 2; };
const PH_FIT = env('PH_FIT', 0.95), OUT_FIT = env('OUT_FIT', 0.98);
let half = []; for (let k = 0; k <= Math.round(OUT_FIT / 0.01); k++){ const r = edgeR(k); if (r !== null) half.push([k * 0.01, r]); }
// one smooth even polynomial r(phi) through the scanned edge, pinned to the crown at +-PH_END
const PH_END = env('PH_END', 1.11), R_END = crownR(PH_END) - env('END_IN', 0.006), DEG = env('ODEG', 5);
const outR = (() => {
  const rows = half.map(([f, r]) => [Array.from({length: DEG + 1}, (_, k) => f ** (2 * k)), r, 1]);
  rows.push([Array.from({length: DEG + 1}, (_, k) => PH_END ** (2 * k)), R_END, 1e4]);
  const n = DEG + 1, A = Array.from({length: n}, () => new Float64Array(n + 1));
  for (const [F, y, w] of rows) for (let p = 0; p < n; p++){ for (let q = 0; q < n; q++) A[p][q] += w * F[p] * F[q]; A[p][n] += w * F[p] * y; }
  for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) if (r !== c){ const m = A[r][c] / A[c][c]; for (let q = c; q <= n; q++) A[r][q] -= m * A[c][q]; }
  const w = A.map((row, i) => row[n] / row[i]);
  const rms = Math.sqrt(half.reduce((s, [f, r]) => s + (w.reduce((t, c, k) => t + c * f ** (2 * k), 0) - r) ** 2, 0) / half.length);
  console.log(`outline fit rms ${rms.toFixed(4)}`);
  return f => w.reduce((t, c, k) => t + c * f ** (2 * k), 0);
})();
let outline = []; for (let k = 0; k <= 2000; k++){ const f = -PH_END + 2 * PH_END * k / 2000, r = outR(f); outline.push([r * Math.sin(f), 0, CZ + r * Math.cos(f)]); }
const resample = (P, n) => { const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i-1] + len(sub(P[i], P[i-1]))); const L = cum.at(-1), outP = [];
  for (let k = 0; k <= n; k++){ const d = L * k / n; let i = cum.findIndex(c => c >= d); if (i <= 0) i = 1; const f = (d - cum[i-1]) / ((cum[i] - cum[i-1]) || 1); outP.push(add(P[i-1], mul(sub(P[i], P[i-1]), f))); } return outP; };
const NU = env('NU', 480);
outline = resample(outline, NU);
const ph0 = phiOf(outline[0][0], outline[0][2]), ph1 = phiOf(outline.at(-1)[0], outline.at(-1)[2]);

// ---------- 2. surface fit: top and underside as smooth polynomials y(x, z), symmetric in x ----------
const basis = []; for (let a = 0; 2 * a <= 6; a++) for (let b = 0; 2 * a + b <= 6; b++) basis.push([2 * a, b]);
const feat = (x, z) => basis.map(([a, b]) => x ** a * (z - 0.4) ** b);
function fit(tris, up){
  const rows = [], ys = [];
  for (const t of tris){ if (up ? t.n[1] < 0.6 : t.n[1] > -0.6) continue; const f = phiOf(t.c[0], t.c[2]), r = rOf(t.c[0], t.c[2]);
    if (Math.abs(f) > PH_FIT || r < crownR(f) + 0.012) continue;
    // stay clear of the old edge binding
    const k = Math.round(Math.abs(f) / 0.01), re = edgeR(k); if (re === null || r > re - 0.03) continue;
    rows.push(feat(t.c[0], t.c[2])); ys.push(t.c[1]); }
  const n = basis.length, A = Array.from({length: n}, () => new Float64Array(n + 1));
  rows.forEach((F, j) => { for (let p = 0; p < n; p++){ for (let q = 0; q < n; q++) A[p][q] += F[p] * F[q]; A[p][n] += F[p] * ys[j]; } });
  for (let p = 0; p < n; p++) A[p][p] += 1e-9;
  for (let c = 0; c < n; c++){ let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r; [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < n; r++) if (r !== c){ const m = A[r][c] / A[c][c]; for (let q = c; q <= n; q++) A[r][q] -= m * A[c][q]; } }
  const w = A.map((row, i) => row[n] / row[i]);
  const res = rows.map((F, j) => F.reduce((s, x, i) => s + x * w[i], 0) - ys[j]);
  console.log(`${up ? 'top' : 'underside'} fit: ${rows.length} samples, rms ${Math.sqrt(res.reduce((s, x) => s + x * x, 0) / res.length).toFixed(4)}`);
  return (x, z) => feat(x, z).reduce((s, v, i) => s + v * w[i], 0);
}
const yTop = fit(trisOf('brim'), true), yBot = fit(trisOf('underbrim'), false);
const midY = (x, z) => (yTop(x, z) + yBot(x, z)) / 2;
const T = THICK || (() => { const s = []; for (let f = -0.8; f <= 0.8; f += 0.05) for (let r = 0.75; r < 1.0; r += 0.05){ const x = r * Math.sin(f), z = CZ + r * Math.cos(f); s.push(yTop(x, z) - yBot(x, z)); } return median(s); })();
console.log(`board thickness ${T.toFixed(4)} (${(T / MM).toFixed(1)} mm), outline ${outline.length} points, ends at ${ph0.toFixed(3)} / ${ph1.toFixed(3)} rad`);
const midN = (x, z) => { const h = 1e-3; const dx = (midY(x + h, z) - midY(x - h, z)) / (2 * h), dz = (midY(x, z + h) - midY(x, z - h)) / (2 * h); return norm([-dx, 1, -dz]); };

// ---------- 3. the solid: per outline point a cross-section running inner top -> edge fold -> inner underside ----------
// plan normal of the outline (pointing away from the crown)
const tang = outline.map((p, i) => norm(sub(outline[Math.min(i + 1, NU)], outline[Math.max(i - 1, 0)])));
const nOut = tang.map((t, i) => { let n = [t[2], 0, -t[0]]; const p = outline[i]; if (n[0] * p[0] + n[2] * (p[2] - CZ) < 0) n = mul(n, -1); return n; });
// inner line: hidden inside the crown base, at the same angles spread evenly between the outline's end angles
const inner = outline.map((p, i) => { const f = ph0 + (ph1 - ph0) * i / NU, r = crownR(f) - INSET; return [r * Math.sin(f), 0, CZ + r * Math.cos(f)]; });
// make the inner line follow the outline's angle where the brim is narrow (ends), so rulings don't cross
for (let i = 0; i <= NU; i++){ const f = phiOf(outline[i][0], outline[i][2]), w = Math.min(1, Math.max(0, (rOf(outline[i][0], outline[i][2]) - crownR(f)) / 0.1));
  const fi = phiOf(inner[i][0], inner[i][2]), g = fi + (f - fi) * (1 - w), r = crownR(g) - INSET; inner[i] = [r * Math.sin(g), 0, CZ + r * Math.cos(g)]; }

const NV = env('NV', 36);
const rad = T / 2 * BULGE;             // radius of the rolled edge
const RAMP = env('RAMP', 4.0);         // thickness ramps from T up to 2*rad over this many edge radii
const grid = [];                       // grid[i] = [{p, part}] for the whole closed cross-section
const brimTopAt = (x, z) => add([x, midY(x, z), z], mul(midN(x, z), T / 2));
for (let i = 0; i <= NU; i++){
  const O = outline[i], n = nOut[i], C0 = sub(O, mul(n, rad)); // edge centre in plan
  const I = inner[i], cs = [];
  const halfT = s => { const dEdge = len(sub(C0, add(I, mul(sub(C0, I), s)))), u = Math.min(1, dEdge / (RAMP * rad)); const e = 1 - u; return T / 2 + (rad - T / 2) * e * e * (3 - 2 * e); };
  const along = s => { const q = add(I, mul(sub(C0, I), s)); return [q[0], midY(q[0], q[2]), q[2]]; };
  // top: inner -> edge centre (cosine spacing so it's finer near the edge)
  for (let k = 0; k <= NV; k++){ const s = Math.sin(k / NV * Math.PI / 2); const m = along(s), N = midN(m[0], m[2]); cs.push({p: add(m, mul(N, halfT(s))), c: m}); }
  // fold: half-round about the edge centre, top -> outward -> underside
  { const m = along(1), N = midN(m[0], m[2]), o = norm(sub(n, mul(N, dot(n, N))));
    for (let k = 1; k < EDGE_SEG; k++){ const a = Math.PI / 2 - Math.PI * k / EDGE_SEG; cs.push({p: add(m, add(mul(N, Math.sin(a) * rad), mul(o, Math.cos(a) * rad))), c: m}); } }
  // underside: edge centre -> inner
  for (let k = NV; k >= 0; k--){ const s = Math.sin(k / NV * Math.PI / 2); const m = along(s), N = midN(m[0], m[2]); cs.push({p: sub(m, mul(N, halfT(s))), c: m}); }
  grid.push(cs);
}
const NC = grid[0].length;
// smooth normals from the grid (central differences across the continuous surface)
const P = (i, k) => grid[Math.max(0, Math.min(NU, i))][Math.max(0, Math.min(NC - 1, k))].p;
const normals = grid.map((cs, i) => cs.map((_, k) => { const du = sub(P(i + 1, k), P(i - 1, k)), dv = sub(P(i, k + 1), P(i, k - 1)); let nn = norm(cross(du, dv));
  // outward = away from the board's middle
  if (dot(nn, sub(grid[i][k].p, grid[i][k].c)) < 0) nn = mul(nn, -1); return nn; }));

// ---------- 4. meshes per material: the boundary columns are shared, so the surface is seamless ----------
const parts = {brim: {pos: [], nor: [], uv: [], idx: []}, brim_edge: {pos: [], nor: [], uv: [], idx: []}, underbrim: {pos: [], nor: [], uv: [], idx: []}};
const ranges = {brim: [0, NV], brim_edge: [NV, NC - 1 - NV], underbrim: [NC - 1 - NV, NC - 1]};
for (const [name, [k0, k1]] of Object.entries(ranges)){
  const G = parts[name], id = (i, k) => i * (k1 - k0 + 1) + (k - k0);
  for (let i = 0; i <= NU; i++) for (let k = k0; k <= k1; k++){ const p = grid[i][k].p; G.pos.push(...p); G.nor.push(...normals[i][k]); G.uv.push(p[0] * 2 + 0.5, p[2] * 2); }
  for (let i = 0; i < NU; i++) for (let k = k0; k < k1; k++){ const a = id(i, k), b = id(i + 1, k), c = id(i, k + 1), d = id(i + 1, k + 1); G.idx.push(a, c, b, b, c, d); }
}
// end caps (at the crown, hidden in it) close the solid
for (const i of [0, NU]){ const G = parts.brim, base = G.pos.length / 3, c = mul(grid[i].reduce((s, q) => add(s, q.p), [0, 0, 0]), 1 / NC), nn = mul(tang[i], i ? 1 : -1);
  G.pos.push(...c); G.nor.push(...nn); G.uv.push(c[0] * 2 + 0.5, c[2] * 2);
  for (let k = 0; k < NC; k++){ G.pos.push(...grid[i][k].p); G.nor.push(...nn); G.uv.push(grid[i][k].p[0] * 2 + 0.5, grid[i][k].p[2] * 2); }
  for (let k = 0; k + 1 < NC; k++) G.idx.push(base, base + 1 + k, base + 2 + k); }

// ---------- 5. stitch rows following the edge, top and underside ----------
const STITCH = env('STITCH', 2.6 * MM), GAP = env('GAP', 1.1 * MM), THREAD = env('THREAD', 0.42 * MM);
const geo = {brim_stitching: {pos: [], nor: [], idx: []}, underbrim_stitching: {pos: [], nor: [], idx: []}};
function stitchRow(target, path){
  if (path.length < 2) return 0;
  const G = geo[target], cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i-1] + len(sub(path[i].p, path[i-1].p)));
  const total = cum.at(-1), pitch = STITCH + GAP, count = Math.floor((total - GAP) / pitch), off = (total - count * pitch + GAP) / 2;
  const at = d => { let i = cum.findIndex(c => c >= d); if (i <= 0) i = 1; const f = (d - cum[i-1]) / ((cum[i] - cum[i-1]) || 1); return {p: add(path[i-1].p, mul(sub(path[i].p, path[i-1].p), f)), n: norm(add(mul(path[i-1].n, 1 - f), mul(path[i].n, f)))}; };
  for (let c = 0; c < count; c++){
    const A = at(off + c * pitch), B = at(off + c * pitch + STITCH), mid = mul(add(A.p, B.p), 0.5), n = norm(add(A.n, B.n)), t = norm(sub(B.p, A.p)), sd = norm(cross(n, t)), hl = len(sub(B.p, A.p)) / 2;
    const LON = 8, LAT = 5, base = G.pos.length / 3;
    for (let i = 0; i <= LAT; i++){ const u = -1 + 2 * i / LAT;
      for (let j = 0; j < LON; j++){ const th = j / LON * 2 * Math.PI, rr = Math.max(Math.sqrt(Math.max(0, 1 - u * u)), 0.35);
        const p = add(add(add(mid, mul(t, u * hl)), mul(sd, Math.cos(th) * THREAD * rr)), mul(n, Math.sin(th) * THREAD * 0.7 * rr + THREAD * 0.25));
        G.pos.push(...p); G.nor.push(...norm(add(add(mul(t, u * 0.6), mul(sd, Math.cos(th))), mul(n, Math.sin(th))))); } }
    for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++){ const a0 = base + i * LON + j, a1 = base + i * LON + (j + 1) % LON, b0 = a0 + LON, b1 = a1 + LON; G.idx.push(a0, b0, a1, a1, b0, b1); }
  }
  return count;
}
let nTop = 0, nBot = 0;
for (let r = 0; r < ROWS; r++){
  const d = rad + D0 + r * DSTEP; // from the outline, measured in plan
  let runTop = [], runBot = []; const flush = () => { if (runTop.length > 8){ nTop += stitchRow('brim_stitching', runTop); nBot += stitchRow('underbrim_stitching', runBot); } runTop = []; runBot = []; };
  for (let i = 0; i <= NU; i++){
    const q = sub(outline[i], mul(nOut[i], d)), f = phiOf(q[0], q[2]);
    // stop where the row would run into the crown (with a little margin) or cross the opposite side
    if (rOf(q[0], q[2]) < crownR(f) + 3 * MM){ flush(); continue; }
    const m = [q[0], midY(q[0], q[2]), q[2]], N = midN(q[0], q[2]);
    runTop.push({p: add(m, mul(N, T / 2)), n: N}); runBot.push({p: sub(m, mul(N, T / 2)), n: mul(N, -1)});
  }
  flush();
}
console.log(`stitch rows ${ROWS}: ${nTop} stitches on top, ${nBot} underneath`);

// ---------- 6. write: replace the geometry of the existing brim meshes ----------
const buf = root.listBuffers()[0];
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
for (const [name, G] of Object.entries({...parts, ...geo})){
  const prim = meshBy[name].listPrimitives()[0], nV = G.pos.length / 3;
  for (const s of prim.listSemantics()){ const a = prim.getAttribute(s); prim.setAttribute(s, null); if (a.listParents().length <= 1) a.dispose(); }
  prim.setAttribute('POSITION', acc('VEC3', new Float32Array(G.pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(G.nor)));
  if (G.uv){ prim.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(G.uv)));
    const c = Math.round(SHADE_V * 65535), col = new Uint16Array(nV * 4); for (let v = 0; v < nV; v++) col.set([c, c, c, 65535], v * 4);
    prim.setAttribute('COLOR_0', acc('VEC4', col).setNormalized(true)); }
  const old = prim.getIndices(); prim.setIndices(acc('SCALAR', nV > 65535 ? new Uint32Array(G.idx) : new Uint16Array(G.idx))); if (old.listParents().length <= 1) old.dispose();
  console.log(name, nV, 'vertices', G.idx.length / 3, 'triangles');
}
await io.write(out, doc); console.log('wrote', out);
