// Fourth pass: rebuild the stitching like a real A-frame cap.
//  - panel seams: one row of fine stitches either side of each seam, gaps under the seams closed
//  - crown base: one row just above the brim, all along the front
//  - back arch: one row just outside the binding
//  - brim: 8 rows following the brim edge, top and underside
//  - thread is its own material per area, grouped with its part and drawn a shade darker (extras.shade)
// Scale: the crown is ~0.78 units tall (~11.5 cm), so 1 mm ~ 0.0068 units.
// usage: node fix4.mjs in.glb out.glb
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';

const [,, src, out] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src), root = doc.getRoot(), scene = root.listScenes()[0];
const env = (k, d) => +(process.env[k] ?? d);
const MM = 0.0068;
const meshBy = Object.fromEntries(root.listMeshes().map(m => [m.getName(), m]));
const CROWN = [1, 2, 3, 4, 5].map(i => 'crown_panel_' + i);

// ---------- small vector + spatial helpers ----------
const add = (a, b) => a.map((x, i) => x + b[i]), sub = (a, b) => a.map((x, i) => x - b[i]), mul = (a, s) => a.map(x => x * s);
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2], len = a => Math.hypot(...a), norm = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
class Grid {
  constructor(h){ this.h = h; this.m = new Map(); }
  add(p, id){ const k = p.map(v => Math.floor(v / this.h)).join(','); let b = this.m.get(k); if (!b) this.m.set(k, b = []); b.push([p, id]); }
  nearest(p, r){ const c = p.map(v => Math.floor(v / this.h)), R = Math.ceil(r / this.h); let best = null, bd = r * r;
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++){ const b = this.m.get((c[0]+i)+','+(c[1]+j)+','+(c[2]+k)); if (!b) continue;
      for (const [q, id] of b){ const s = (q[0]-p[0])**2 + (q[1]-p[1])**2 + (q[2]-p[2])**2; if (s <= bd){ bd = s; best = id; } } }
    return best; }
}
function readMesh(name){
  const prim = meshBy[name].listPrimitives()[0], P = prim.getAttribute('POSITION').getArray(), N = prim.getAttribute('NORMAL')?.getArray();
  const nV = P.length / 3, pos = [], nor = [];
  for (let v = 0; v < nV; v++){ pos.push([P[3*v], P[3*v+1], P[3*v+2]]); nor.push(N ? norm([N[3*v], N[3*v+1], N[3*v+2]]) : [0, 1, 0]); }
  const idx = prim.getIndices().getArray(), tris = [];
  for (let t = 0; t < idx.length; t += 3){ const a = pos[idx[t]], b = pos[idx[t+1]], c = pos[idx[t+2]]; tris.push({c: mul(add(add(a, b), c), 1/3), n: norm(cross(sub(b, a), sub(c, a)))}); }
  const g = new Grid(0.01); pos.forEach((p, i) => g.add(p, i));
  return {name, prim, pos, nor, tris, g};
}
const R = Object.fromEntries([...CROWN, 'brim', 'underbrim', 'brim_edge', 'back_arch_binding', 'button'].map(n => [n, readMesh(n)]));
// snap a point onto a mesh surface (tangent plane of the nearest vertex); returns [point, normal]
function snap(meshes, p, r = 0.05){
  let best = null, bd = Infinity;
  for (const m of meshes){ const i = m.g.nearest(p, r); if (i === null) continue; const d = len(sub(m.pos[i], p)); if (d < bd){ bd = d; best = [m, i]; } }
  if (!best) return null;
  const [m, i] = best, v = m.pos[i], n = m.nor[i];
  return [sub(p, mul(n, dot(sub(p, v), n))), n, m.name];
}
const smooth = (pts, w, passes) => { let a = pts; for (let k = 0; k < passes; k++) a = a.map((_, i) => { const s = a.slice(Math.max(0, i - w), i + w + 1); return [0, 1, 2].map(j => s.reduce((t, q) => t + q[j], 0) / s.length); }); return a; };
const resample = (pts, step) => { const out = [pts[0]]; let acc = 0; for (let i = 1; i < pts.length; i++){ let a = pts[i-1], b = pts[i], d = len(sub(b, a)); while (acc + d >= step){ const f = (step - acc) / d; a = add(a, mul(sub(b, a), f)); out.push(a); d = len(sub(b, a)); acc = 0; } acc += d; } return out; };
const median = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// ---------- thread geometry: each stitch is a flattened capsule lying on the surface ----------
const geo = {crown_stitching_extra: {pos: [], nor: [], idx: []}, brim_stitching: {pos: [], nor: [], idx: []}, underbrim_stitching: {pos: [], nor: [], idx: []}};
const STITCH = env('STITCH', 2.6 * MM), GAP = env('GAP', 1.1 * MM), THREAD = env('THREAD', 0.42 * MM);
function stitchRow(target, path /* [{p, n}] on the surface */){
  if (path.length < 2) return 0;
  const P = resample(path.map(q => q.p), 0.002), G = geo[target];
  // normals: carry from the nearest input sample
  const nAt = p => { let best = path[0].n, bd = Infinity; for (const q of path){ const d = len(sub(q.p, p)); if (d < bd){ bd = d; best = q.n; } } return best; };
  let s = 0, cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i-1] + len(sub(P[i], P[i-1])));
  const total = cum.at(-1), pitch = STITCH + GAP, count = Math.floor((total - GAP) / pitch);
  const off = (total - count * pitch + GAP) / 2;
  const at = d => { let i = cum.findIndex(c => c >= d); if (i <= 0) i = 1; const f = (d - cum[i-1]) / ((cum[i] - cum[i-1]) || 1); return add(P[i-1], mul(sub(P[i], P[i-1]), f)); };
  let k = 0;
  for (let c = 0; c < count; c++){
    const d0 = off + c * pitch, d1 = d0 + STITCH, a = at(d0), b = at(d1), mid = mul(add(a, b), 0.5);
    const n = nAt(mid), t = norm(sub(b, a)), sd = norm(cross(n, t)), hl = len(sub(b, a)) / 2;
    const LON = 8, LAT = 5, base = G.pos.length / 3;
    for (let i = 0; i <= LAT; i++){ const u = -1 + 2 * i / LAT;            // along the stitch
      for (let j = 0; j < LON; j++){ const th = j / LON * 2 * Math.PI, rr = Math.sqrt(Math.max(0, 1 - u * u)) ;
        const cs = Math.cos(th) * THREAD * Math.max(rr, 0.35), sn = Math.sin(th) * THREAD * 0.7 * Math.max(rr, 0.35);
        const p = add(add(add(mid, mul(t, u * hl)), mul(sd, cs)), mul(n, sn + THREAD * 0.25));
        G.pos.push(...p); G.nor.push(...norm(add(add(mul(t, u * 0.6), mul(sd, Math.cos(th))), mul(n, Math.sin(th))))); } }
    for (let i = 0; i < LAT; i++) for (let j = 0; j < LON; j++){ const a0 = base + i * LON + j, a1 = base + i * LON + (j + 1) % LON, b0 = a0 + LON, b1 = a1 + LON; G.idx.push(a0, a1, b0, a1, b1, b0); }
    k++;
  }
  return k;
}
// extra geometry appended to existing parts (seam backing strips)
const extra = Object.fromEntries(CROWN.map(n => [n, {pos: [], nor: [], idx: []}]));

// ---------- 1. panel seams ----------
const btn = R.button.pos.reduce((s, p) => add(s, p), [0, 0, 0]).map(x => x / R.button.pos.length);
const BTN_R = Math.max(...R.button.pos.map(p => len(sub(p, btn))));
const bindG = R.back_arch_binding.g;
const ROW_OFF = env('ROW_OFF', 1.8 * MM), BAND = env('BAND', 6 * MM), GROOVE = env('GROOVE', 0.5 * MM);
const crownMeshes = CROWN.map(n => R[n]);
// 1a. seam lines between neighbouring panels, from under the button down to the bottom edge
const seams = [];
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++){
  const A = R[CROWN[i]], B = R[CROWN[j]], pts = [];
  A.pos.forEach(p => { const q = B.g.nearest(p, 0.007); if (q !== null) pts.push(mul(add(p, B.pos[q]), 0.5)); });
  if (pts.length < 100) continue;
  const bins = new Map(); for (const p of pts){ const k = Math.floor(len(sub(p, btn)) / 0.01); (bins.get(k) ?? bins.set(k, []).get(k)).push(p); }
  let line = [...bins.keys()].sort((a, b) => a - b).filter(k => bins.get(k).length >= 3).map(k => [0, 1, 2].map(c => median(bins.get(k).map(p => p[c]))));
  line = resample(smooth(line, 2, 3), 0.002);
  seams.push({A, B, line});
}
// 1b. close the slits in the scan along each seam with a hidden trough just under the surface
for (const {A, B, line} of (env('TROUGH', 0) ? seams : [])){
  const minY = Math.min(...[...A.pos, ...B.pos].map(p => p[1]));
  const L2 = line.filter(p => len(sub(p, btn)) > BTN_R + 1 * MM && p[1] > minY + 1 * MM);
  const strips = {[A.name]: [], [B.name]: []};
  L2.forEach((p, k) => {
    const s0 = snap([A, B], p); if (!s0) return; const n = s0[1];
    const t = norm(sub(L2[Math.min(k + 1, L2.length - 1)], L2[Math.max(k - 1, 0)])), side = norm(cross(n, t));
    const testP = add(p, mul(side, 4 * MM)), dA = len(sub(A.pos[A.g.nearest(testP, 0.05) ?? 0], testP)), dB = len(sub(B.pos[B.g.nearest(testP, 0.05) ?? 0], testP));
    for (const M of [A, B]){
      const dir = (dA < dB) === (M === A) ? side : mul(side, -1);
      // profile measured from the seam line along the shared normal (no per-point snapping, so nothing pokes through)
      const prof = [[0, env('T0', 0.0040)], [2.5 * MM, env('T1', 0.0030)], [5 * MM, env('T2', 0.0018)]].map(([o, dpt]) => sub(add(p, mul(dir, o)), mul(n, dpt)));
      strips[M.name].push([...prof, n]);
    }
  });
  for (const nm of [A.name, B.name]){
    const S = smoothStrip(strips[nm]), E = extra[nm];
    for (let k = 0; k + 1 < S.length; k++) for (let c = 0; c < 2; c++){ const b0 = E.pos.length / 3; for (const q of [S[k][c], S[k][c+1], S[k+1][c], S[k+1][c+1]]) E.pos.push(...q); for (let r = 0; r < 4; r++) E.nor.push(...S[k][3]); E.idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3, b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2); }
  }
}
function smoothStrip(S){ if (S.length < 3) return S; const cols = [0, 1, 2].map(c => smooth(S.map(r => r[c]), 2, 2)); return S.map((r, k) => [cols[0][k], cols[1][k], cols[2][k], r[3]]); }
console.log(`panel seams: ${seams.length} (slit troughs added; the scan's own seam stitching is kept)`);

// ---------- 2. brim rows (top and underside) ----------
const CZ = -0.22, phiOf = p => Math.atan2(p[0], p[2] - CZ), rOf = p => Math.hypot(p[0], p[2] - CZ);
// outline = centre line of the brim-edge trim, as r(phi)
const eb = new Map(); for (const p of R.brim_edge.pos){ const k = Math.round(phiOf(p) / 0.01); (eb.get(k) ?? eb.set(k, []).get(k)).push(rOf(p)); }
let outline = [...eb.keys()].sort((a, b) => a - b).filter(k => eb.get(k).length >= 4).map(k => { const ph = k * 0.01, r = median(eb.get(k)); return [r * Math.sin(ph), 0, CZ + r * Math.cos(ph)]; });
outline = smooth(outline, 3, 3);
const distOutline = (x, z) => { let b = Infinity; for (let i = 0; i + 1 < outline.length; i++){ const a = outline[i], c = outline[i+1], ex = c[0]-a[0], ez = c[2]-a[2], l2 = ex*ex + ez*ez || 1; let f = ((x-a[0])*ex + (z-a[2])*ez) / l2; f = Math.max(0, Math.min(1, f)); b = Math.min(b, Math.hypot(x - a[0] - f*ex, z - a[2] - f*ez)); } return b; };
// crown base radius per phi (so rows stop at the crown)
const cb = new Map(); for (const m of crownMeshes) for (const p of m.pos) if (p[1] < -0.2){ const k = Math.round(phiOf(p) / 0.02); cb.set(k, Math.max(cb.get(k) ?? 0, rOf(p))); }
const crownR = ph => cb.get(Math.round(ph / 0.02)) ?? 0.7;
// surface height grids for the brim top and the underside
const hgrid = (mesh, up) => { const m = new Map(); for (const t of mesh.tris) if (up ? t.n[1] > 0.5 : t.n[1] < -0.5){ const k = Math.floor(t.c[0] / 0.01) + ',' + Math.floor(t.c[2] / 0.01); (m.get(k) ?? m.set(k, []).get(k)).push(t); } return m; };
const HT = hgrid(R.brim, true), HU = hgrid(R.underbrim, false);
const surfAt = (H, x, z) => { const ys = [], ns = []; const i0 = Math.floor(x / 0.01), j0 = Math.floor(z / 0.01); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++){ const b = H.get((i0+i)+','+(j0+j)); if (b) for (const t of b) if (Math.hypot(t.c[0]-x, t.c[2]-z) < 0.02){ ys.push(t.c[1]); ns.push(t.n); } } if (ys.length < 3) return null; const n = norm(ns.reduce((s, q) => add(s, q), [0, 0, 0])); return [median(ys), n]; };
const ROWS = env('ROWS', 8), D0 = env('D0', 4.2 * MM), DSTEP = env('DSTEP', 6.2 * MM);
const ph0 = phiOf(outline[0]), ph1 = phiOf(outline.at(-1));
let brimStitches = 0, underStitches = 0;
for (let k = 0; k < ROWS; k++){
  const d = D0 + k * DSTEP, top = [], under = [];
  for (let ph = ph0; ph <= ph1; ph += 0.004){
    // the outline radius on this ray, then walk inward to distance d
    let ro = null; for (let i = 0; i + 1 < outline.length; i++){ const a = phiOf(outline[i]), b = phiOf(outline[i+1]); if (ph >= a && ph <= b){ const f = (ph - a) / ((b - a) || 1); ro = rOf(outline[i]) + f * (rOf(outline[i+1]) - rOf(outline[i])); break; } }
    if (ro === null) continue;
    let lo = ro, hi = ro - 3 * d - 0.05, P = null;
    const at = r => [r * Math.sin(ph), 0, CZ + r * Math.cos(ph)];
    if (distOutline(...[at(hi)[0], at(hi)[2]]) < d){ continue; }
    for (let it = 0; it < 30; it++){ const m = (lo + hi) / 2, q = at(m); if (distOutline(q[0], q[2]) < d) lo = m; else hi = m; }
    const r = (lo + hi) / 2; if (r < crownR(ph) + 2.5 * MM){ top.push(null); under.push(null); continue; }
    const q = at(r), st = surfAt(HT, q[0], q[2]), su = surfAt(HU, q[0], q[2]);
    const exact = (st0, mesh, up) => { if (!st0) return null; const s1 = snap([mesh], [q[0], st0[0], q[2]], 0.03); if (!s1) return null; const n = up ? (s1[1][1] > 0 ? s1[1] : mul(s1[1], -1)) : (s1[1][1] < 0 ? s1[1] : mul(s1[1], -1)); return {p: s1[0], n}; };
    top.push(exact(st, R.brim, true)); under.push(exact(su, R.underbrim, false));
  }
  const runs = arr => { const out = [[]]; for (const x of arr){ if (x) out.at(-1).push(x); else if (out.at(-1).length) out.push([]); } return out.filter(r => r.length > 8); };
  for (const run of runs(top)) brimStitches += stitchRow('brim_stitching', run);
  for (const run of runs(under)) underStitches += stitchRow('underbrim_stitching', run);
}
console.log(`brim rows: ${ROWS}, stitches top ${brimStitches}, underside ${underStitches}`);

// ---------- 3. crown base row along the front ----------
if (env('BASE_ROW', 0)) {
  const bins = new Map();
  for (const t of R.brim.tris){ if (t.n[1] < 0.5) continue; let near = false; for (const m of crownMeshes) if (m.g.nearest(t.c, 0.012) !== null){ near = true; break; } if (!near) continue; const k = Math.round(phiOf(t.c) / 0.02); (bins.get(k) ?? bins.set(k, []).get(k)).push(t.c); }
  let line = [...bins.keys()].sort((a, b) => a - b).filter(k => bins.get(k).length >= 4).map(k => [0, 1, 2].map(c => median(bins.get(k).map(p => p[c]))));
  line = smooth(line, 2, 3).map(p => add(p, [0, env('BASE_UP', 3.2 * MM), 0]));
  const row = []; for (const p of resample(line, 0.004)){ const s = snap(crownMeshes, add(p, mul(norm([p[0], 0, p[2] - CZ]), 0.01)), 0.06); if (s) row.push({p: s[0], n: s[1]}); }
  console.log('crown base row stitches:', stitchRow('crown_stitching_extra', smoothPath(row)));
}
function smoothPath(row){ const ps = smooth(row.map(q => q.p), 2, 2); return ps.map((p, i) => ({p, n: row[i].n})); }

// ---------- 4. back arch row just outside the binding ----------
if (env('ARCH_ROW', 0)) {
  const B = R.back_arch_binding, Ay = -0.3;
  const bins = new Map();
  for (let v = 0; v < B.pos.length; v++){ const p = B.pos[v]; if (p[2] > -0.6 || B.nor[v][2] > -0.2) continue; const a = Math.atan2(p[0], p[1] - Ay), k = Math.round(a / 0.03); const r = Math.hypot(p[0], p[1] - Ay); const c = bins.get(k); if (!c || r > c.r) bins.set(k, {r, p}); }
  const keys = [...bins.keys()].sort((a, b) => a - b);
  let line = keys.map(k => { const {r, p} = bins.get(k), a = Math.atan2(p[0], p[1] - Ay), rr = r + env('ARCH_OFF', 1.8 * MM); return [rr * Math.sin(a), Ay + rr * Math.cos(a), p[2] - 0.005]; });
  line = smooth(line, 2, 3).filter(p => p[1] > -0.17);
  const row = []; for (const p of resample(line, 0.004)){ const s = snap(crownMeshes, p, 0.05); if (s) row.push({p: s[0], n: s[1]}); }
  console.log('back arch row stitches:', stitchRow('crown_stitching_extra', smoothPath(row)));
}

// ---------- write: remove old stitching, add thread meshes, append seam backing ----------
{
  const sm = meshBy.seam_stitching, prim = sm.listPrimitives()[0], P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
  const brimG = new Grid(0.01); for (const n of ['brim', 'underbrim', 'brim_edge']) for (const p of R[n].pos) brimG.add(p, 1);
  const keep = []; let dropped = 0;
  // stitches lying on the brim go (the new rows replace them); stitches on the crown stay
  const comp = new Map();   // group triangles into stitches by shared vertex position, decide per stitch
  const key = v => Math.round(P[3*v] * 2e4) + ',' + Math.round(P[3*v+1] * 2e4) + ',' + Math.round(P[3*v+2] * 2e4);
  const parent = new Map(), find = x => { while (parent.get(x) !== x){ parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (let v = 0; v < P.length / 3; v++){ const k = key(v); if (!parent.has(k)) parent.set(k, k); }
  for (let t = 0; t < I.length; t += 3){ const a = find(key(I[t])), b = find(key(I[t+1])), c = find(key(I[t+2])); parent.set(b, a); parent.set(find(c), a); }
  for (let t = 0; t < I.length; t += 3){ const r = find(key(I[t])); let e = comp.get(r); if (!e) comp.set(r, e = {tris: [], onBrim: 0, n: 0}); e.tris.push(t); for (let k = 0; k < 3; k++){ const v = I[t+k]; e.n++; if (brimG.nearest([P[3*v], P[3*v+1], P[3*v+2]], 0.012) !== null) e.onBrim++; } }
  for (const e of comp.values()){ if (e.onBrim > e.n * 0.5){ dropped += e.tris.length; continue; } for (const t of e.tris) keep.push(I[t], I[t+1], I[t+2]); }
  prim.getIndices().setArray(P.length / 3 > 65535 ? new Uint32Array(keep) : new Uint16Array(keep));
  sm.setName('crown_stitching'); for (const n of root.listNodes()) if (n.getMesh() === sm) n.setName('crown_stitching');
  prim.getMaterial().setName('crown_stitching').setExtras({group: 'crown', shade: env('SHADE', 0.82)}).setRoughnessFactor(0.75);
  console.log(`scan stitching: kept ${keep.length / 3} crown triangles, removed ${dropped} brim triangles`);
}
const buf = root.listBuffers()[0];
const groupOf = {crown_stitching_extra: 'crown', brim_stitching: 'brim', underbrim_stitching: 'underbrim'};
for (const [name, G] of Object.entries(geo)){
  if (!G.idx.length) continue;
  const mat = doc.createMaterial(name).setBaseColorFactor([0.8, 0.8, 0.8, 1]).setRoughnessFactor(0.75).setMetallicFactor(0).setExtras({group: groupOf[name], shade: env('SHADE', 0.82)});
  const prim = doc.createPrimitive().setMaterial(mat)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(G.pos)).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(G.nor)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(G.pos.length / 3 > 65535 ? new Uint32Array(G.idx) : new Uint16Array(G.idx)).setBuffer(buf));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  console.log(name, G.idx.length / 3, 'triangles');
}
for (const [name, E] of Object.entries(extra)){
  console.log('seam backing', name, E.idx.length / 3, 'triangles');
  if (!E.idx.length) continue;
  const M = R[name], prim = M.prim, sem = prim.listSemantics(), base = M.pos.length;
  for (const s of sem){
    const acc = prim.getAttribute(s), A = acc.getArray(), sz = acc.getElementSize(), outA = Array.from(A);
    for (let v = 0; v < E.pos.length / 3; v++){
      const p = E.pos.slice(3*v, 3*v+3);
      if (s === 'POSITION') outA.push(...p); else if (s === 'NORMAL') outA.push(...E.nor.slice(3*v, 3*v+3));
      else { const nn = M.g.nearest(p, 0.08) ?? 0; for (let k = 0; k < sz; k++) outA.push(A[nn * sz + k]); }
    }
    acc.setArray(new A.constructor(outA));
  }
  const I = Array.from(prim.getIndices().getArray()).concat(E.idx.map(i => i + base));
  prim.getIndices().setArray((base + E.pos.length / 3) > 65535 ? new Uint32Array(I) : new Uint16Array(I));
}
// colour groups: thread follows its part a shade darker
for (const mat of root.listMaterials()){
  const n = mat.getName();
  if (n === 'brim' || n === 'brim_edge') mat.setExtras({...mat.getExtras(), group: 'brim'});
  if (n === 'underbrim') mat.setExtras({...mat.getExtras(), group: 'underbrim'});
}
await io.write(out, doc);
console.log('wrote', out);
