// Second repair pass for the strapback cap.
//  1. Brim corners: flat crown pieces at brim height behind each brim tip go to brim (top) / underbrim (bottom).
//  2. Back arch: the binding's jagged outer edge is trimmed to an even width; the trimmed pieces rejoin the crown.
//  3. The arch binding is renamed back_arch_binding and tagged with the crown panels as one colour group
//     (material extras.group = "crown"), so editors colour them together by default.
// usage: node fix2.mjs in.glb out.glb   (uncompressed input; env: LIP_R, LIP_NY, ARCH_W)
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';

const [,, src, out] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const meshBy = Object.fromEntries(doc.getRoot().listMeshes().map(m => [m.getName(), m]));
const CROWN = [1, 2, 3, 4, 5].map(i => 'crown_panel_' + i);

class Grid {
  constructor(h){ this.h = h; this.m = new Map(); }
  key(x, y, z){ return x + ',' + y + ',' + z; }
  add(p, id){ const k = this.key(...p.map(v => Math.floor(v / this.h))); let b = this.m.get(k); if (!b) this.m.set(k, b = []); b.push([p, id]); }
  nearest(p, r){
    const c = p.map(v => Math.floor(v / this.h)), R = Math.ceil(r / this.h); let best = null, bd = r * r;
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++){
      const b = this.m.get(this.key(c[0]+i, c[1]+j, c[2]+k)); if (!b) continue;
      for (const [q, id] of b){ const s = (q[0]-p[0])**2 + (q[1]-p[1])**2 + (q[2]-p[2])**2; if (s <= bd){ bd = s; best = id; } }
    }
    return best;
  }
}
const pt = (a, i) => [a[3*i], a[3*i+1], a[3*i+2]];
function read(name){
  const prim = meshBy[name].listPrimitives()[0], attrs = {};
  for (const s of prim.listSemantics()){ const a = prim.getAttribute(s); attrs[s] = {arr: a.getArray(), size: a.getElementSize(), type: a.getArray().constructor}; }
  const idx = Array.from(prim.getIndices().getArray()), P = attrs.POSITION.arr, nT = idx.length / 3;
  const cen = new Float32Array(nT * 3), nrm = new Float32Array(nT * 3);
  for (let t = 0; t < nT; t++){
    const [a, b, c] = [idx[3*t], idx[3*t+1], idx[3*t+2]];
    for (let k = 0; k < 3; k++) cen[3*t+k] = (P[3*a+k] + P[3*b+k] + P[3*c+k]) / 3;
    const u = [0, 1, 2].map(k => P[3*b+k] - P[3*a+k]), w = [0, 1, 2].map(k => P[3*c+k] - P[3*a+k]);
    const n = [u[1]*w[2] - u[2]*w[1], u[2]*w[0] - u[0]*w[2], u[0]*w[1] - u[1]*w[0]], l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) nrm[3*t+k] = n[k] / l;
  }
  return {name, prim, attrs, idx, nT, cen, nrm};
}
const M = Object.fromEntries([...CROWN, 'brim', 'underbrim', 'closure'].map(n => [n, read(n)]));
const moves = []; // [fromName, tri, toName]

// ---- 1. brim corner lips ----
const brimG = new Grid(0.01);
for (const n of ['brim', 'underbrim']) for (let t = 0; t < M[n].nT; t++) brimG.add(pt(M[n].cen, t), n);
const LIP_R = +(process.env.LIP_R ?? 0.05), LIP_NY = +(process.env.LIP_NY ?? 0.6);
let lips = 0;
for (const n of ['crown_panel_3', 'crown_panel_5']){
  const g = M[n];
  for (let t = 0; t < g.nT; t++){
    const ny = g.nrm[3*t+1], p = pt(g.cen, t);
    if (Math.abs(ny) < LIP_NY || p[1] > -0.2) continue;          // flat and low only
    if (brimG.nearest(p, LIP_R) === null) continue;               // next to the brim
    moves.push([n, t, ny > 0 ? 'brim' : 'underbrim']); lips++;
  }
}
console.log('corner lip triangles -> brim/underbrim:', lips);

// ---- 2. arch binding: trim to an even width measured from the opening, seen from behind ----
{
  const C = 0.004, X0 = -0.6, Y0 = -0.5, NX = Math.ceil(1.2 / C), NY = Math.ceil(1.0 / C);
  const occ = new Uint8Array(NX * NY);
  const cell = (x, y) => [Math.floor((x - X0) / C), Math.floor((y - Y0) / C)];
  // back-facing surfaces of the crown and binding, rasterised by triangle (sampled at vertices + centroid)
  for (const n of [...CROWN, 'closure']){
    const g = M[n], P = g.attrs.POSITION.arr;
    for (let t = 0; t < g.nT; t++){
      if (g.cen[3*t+2] > -0.3) continue;
      const pts = [pt(g.cen, t), ...[0, 1, 2].map(k => pt(P, g.idx[3*t+k]))];
      // fill the triangle's 2D bounding box at cell resolution (triangles are small)
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      const [i0, j0] = cell(Math.min(...xs), Math.min(...ys)), [i1, j1] = cell(Math.max(...xs), Math.max(...ys));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (i >= 0 && j >= 0 && i < NX && j < NY) occ[j * NX + i] = 1;
    }
  }
  // distance (in cells) from every cell to the nearest empty cell, by two-pass chamfer transform
  const INF = 1e9, dist = new Float32Array(NX * NY);
  for (let k = 0; k < dist.length; k++) dist[k] = occ[k] ? INF : 0;
  const D1 = 1, D2 = Math.SQRT2;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++){ const k = j * NX + i; if (!dist[k]) continue; let d = dist[k];
    if (i > 0) d = Math.min(d, dist[k-1] + D1); if (j > 0){ d = Math.min(d, dist[k-NX] + D1); if (i > 0) d = Math.min(d, dist[k-NX-1] + D2); if (i < NX-1) d = Math.min(d, dist[k-NX+1] + D2); } dist[k] = d; }
  for (let j = NY - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--){ const k = j * NX + i; if (!dist[k]) continue; let d = dist[k];
    if (i < NX-1) d = Math.min(d, dist[k+1] + D1); if (j < NY-1){ d = Math.min(d, dist[k+NX] + D1); if (i < NX-1) d = Math.min(d, dist[k+NX+1] + D2); if (i > 0) d = Math.min(d, dist[k+NX-1] + D2); } dist[k] = d; }
  const g = M.closure, dd = [];
  for (let t = 0; t < g.nT; t++){ const [i, j] = cell(g.cen[3*t], g.cen[3*t+1]); dd.push(dist[j * NX + i] * C); }
  const sorted = [...dd].sort((p, q) => p - q), pc = q => sorted[Math.floor(q * (sorted.length - 1))].toFixed(4);
  console.log('arch band distance from opening: p50', pc(.5), 'p75', pc(.75), 'p90', pc(.9), 'p97', pc(.97), 'max', pc(1));
  const triG = new Grid(0.02); for (const n of CROWN) for (let t = 0; t < M[n].nT; t++) triG.add(pt(M[n].cen, t), n);
  const W = +(process.env.ARCH_W ?? 0.03);
  // smooth field: bilinear sample of the distance grid
  const field = (x, y) => {
    const fx = (x - X0) / C - 0.5, fy = (y - Y0) / C - 0.5, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const at = (a, b) => { a = Math.min(NX - 1, Math.max(0, a)); b = Math.min(NY - 1, Math.max(0, b)); return Math.min(dist[b * NX + a], 50) * C; };
    return (1-u)*(1-v)*at(i, j) + u*(1-v)*at(i+1, j) + (1-u)*v*at(i, j+1) + u*v*at(i+1, j+1);
  };
  // cut every binding triangle along field = W; inner pieces stay binding, outer pieces join the crown
  const P = g.attrs.POSITION.arr, sem = Object.keys(g.attrs);
  const keep = Object.fromEntries(sem.map(s => [s, []])), outer = Object.fromEntries(sem.map(s => [s, []]));
  const vert = v => Object.fromEntries(sem.map(s => [s, Array.from(g.attrs[s].arr.slice(v * g.attrs[s].size, (v + 1) * g.attrs[s].size))]));
  const lerp = (A, B, f) => Object.fromEntries(sem.map(s => [s, A[s].map((x, k) => x + f * (B[s][k] - x))]));
  const emit = (dst, tri) => { for (const V of tri) for (const s of sem) dst[s].push(...V[s]); };
  let cut = 0, nOut = 0;
  for (let t = 0; t < g.nT; t++){
    const V = [0, 1, 2].map(k => vert(g.idx[3*t+k])), f = V.map(x => field(x.POSITION[0], x.POSITION[1]) - W);
    const ins = f.map(x => x <= 0);
    if (ins.every(Boolean)){ emit(keep, V); continue; }
    if (!ins.some(Boolean)){ emit(outer, V); nOut++; continue; }
    cut++;
    // rotate so vertex 0 is the lone one on its side
    let r = [0, 1, 2].find(k => ins[k] !== ins[(k+1)%3] && ins[k] !== ins[(k+2)%3]);
    const a = V[r], b = V[(r+1)%3], c = V[(r+2)%3], fa = f[r], fb = f[(r+1)%3], fc = f[(r+2)%3];
    const ab = lerp(a, b, fa / (fa - fb)), ac = lerp(a, c, fa / (fa - fc));
    const lone = [a, ab, ac], pair = [[ab, b, c], [ab, c, ac]];
    if (ins[r]){ emit(keep, lone); emit(outer, pair[0]); emit(outer, pair[1]); nOut += 2; }
    else { emit(outer, lone); emit(keep, pair[0]); emit(keep, pair[1]); nOut++; }
  }
  // write the binding's kept pieces
  for (const s of sem) g.prim.getAttribute(s).setArray(new g.attrs[s].type(keep[s]));
  const nk = keep.POSITION.length / 3;
  g.prim.getIndices().setArray(nk > 65535 ? Uint32Array.from({length: nk}, (_, i) => i) : Uint16Array.from({length: nk}, (_, i) => i));
  // the outer pieces become a virtual source mesh moved into the nearest crown panels
  const OA = Object.fromEntries(sem.map(s => [s, {arr: Float32Array.from(outer[s]), size: g.attrs[s].size, type: g.attrs[s].type}]));
  const no = outer.POSITION.length / 9, oc = new Float32Array(no * 3);
  for (let t = 0; t < no; t++) for (let k = 0; k < 3; k++) oc[3*t+k] = (OA.POSITION.arr[9*t+k] + OA.POSITION.arr[9*t+3+k] + OA.POSITION.arr[9*t+6+k]) / 3;
  M.archOuter = {name: 'archOuter', attrs: OA, idx: Array.from({length: no * 3}, (_, i) => i), nT: no, cen: oc, virtual: true};
  for (let t = 0; t < no; t++){ const n = triG.nearest(pt(oc, t), 0.15) || 'crown_panel_1'; moves.push(['archOuter', t, n]); }
  console.log('arch: band width', W, '| triangles cut', cut, '| binding keeps', nk / 3, '| pieces -> crown', no);
}

// ---- rebuild ----
const vgrid = {};
function vertGrid(n){
  if (vgrid[n]) return vgrid[n];
  const g = new Grid(0.01), P = M[n].attrs.POSITION.arr; for (let v = 0; v < P.length / 3; v++) g.add(pt(P, v), v); return vgrid[n] = g;
}
const removed = Object.fromEntries(Object.keys(M).map(n => [n, new Set()])), adds = Object.fromEntries(Object.keys(M).map(n => [n, []]));
for (const [from, t, to] of moves){ removed[from].add(t); adds[to].push([from, t]); }
for (const n of Object.keys(M)){
  if (M[n].virtual || (!removed[n].size && !adds[n].length)) continue;
  const g = M[n], sem = Object.keys(g.attrs), outA = Object.fromEntries(sem.map(s => [s, []])), outI = [];
  const push = (S, v) => {
    for (const s of sem){
      const A = g.attrs[s];
      if (S === g || (S.attrs[s] && !s.startsWith('TEXCOORD'))){ const X = S.attrs[s]; for (let k = 0; k < A.size; k++) outA[s].push(X.arr[v * X.size + k]); }
      else { const near = vertGrid(n).nearest(pt(S.attrs.POSITION.arr, v), 0.08) ?? 0; for (let k = 0; k < A.size; k++) outA[s].push(A.arr[near * A.size + k]); }
    }
    return outA.POSITION.length / 3 - 1;
  };
  const rm = new Map();
  for (let t = 0; t < g.nT; t++) if (!removed[n].has(t)) for (let k = 0; k < 3; k++){ const v = g.idx[3*t+k]; if (!rm.has(v)) rm.set(v, push(g, v)); outI.push(rm.get(v)); }
  const rx = new Map();
  for (const [sn, t] of adds[n]) for (let k = 0; k < 3; k++){ const v = M[sn].idx[3*t+k], key = sn + ':' + v; if (!rx.has(key)) rx.set(key, push(M[sn], v)); outI.push(rx.get(key)); }
  for (const s of sem) g.prim.getAttribute(s).setArray(new g.attrs[s].type(outA[s]));
  g.prim.getIndices().setArray(outA.POSITION.length / 3 > 65535 ? new Uint32Array(outI) : new Uint16Array(outI));
  console.log(n, g.nT, '->', outI.length / 3);
}

// ---- 3. names and colour group ----
const root = doc.getRoot();
for (const mat of root.listMaterials()){
  if (mat.getName() === 'closure') mat.setName('back_arch_binding');
  if (CROWN.includes(mat.getName()) || mat.getName() === 'back_arch_binding') mat.setExtras({...mat.getExtras(), group: 'crown'});
}
for (const x of [...root.listMeshes(), ...root.listNodes()]) if (x.getName() === 'closure') x.setName('back_arch_binding');
// ---- 4. remove the added keeper loop ----
for (const node of root.listNodes()) if (node.getName() === 'keeper_loop') node.dispose();
for (const mesh of root.listMeshes()) if (mesh.getName() === 'keeper_loop'){ mesh.listPrimitives().forEach(p => { p.listAttributes().forEach(a => a.dispose()); p.getIndices()?.dispose(); p.dispose(); }); mesh.dispose(); }
for (const mat of root.listMaterials()) if (mat.getName() === 'keeper_loop') mat.dispose();
console.log('keeper loop removed; meshes now:', root.listMeshes().map(m => m.getName()).join(', '));
await io.write(out, doc);
console.log('wrote', out);
