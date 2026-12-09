// Third repair pass for the strapback cap.
//  A. Eyelets: the coloured ring is re-centred on each vent hole (cut along a true circle).
//  B. Crown edge visible under the brim joins the underbrim.
//  C. Crown/binding spikes that stick out over the strap join the strap.
// usage: node fix3.mjs in.glb out.glb eyes.json   (uncompressed input)
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {readFileSync} from 'node:fs';

const [,, src, out, seamsFile] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
const meshBy = Object.fromEntries(doc.getRoot().listMeshes().map(m => [m.getName(), m]));
const CROWN = [1, 2, 3, 4, 5].map(i => 'crown_panel_' + i);
const env = (k, d) => +(process.env[k] ?? d);

class Grid {
  constructor(h){ this.h = h; this.m = new Map(); }
  add(p, id){ const k = p.map(v => Math.floor(v / this.h)).join(','); let b = this.m.get(k); if (!b) this.m.set(k, b = []); b.push([p, id]); }
  nearest(p, r){
    const c = p.map(v => Math.floor(v / this.h)), R = Math.ceil(r / this.h); let best = null, bd = r * r;
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++){
      const b = this.m.get((c[0]+i) + ',' + (c[1]+j) + ',' + (c[2]+k)); if (!b) continue;
      for (const [q, id] of b){ const s = (q[0]-p[0])**2 + (q[1]-p[1])**2 + (q[2]-p[2])**2; if (s <= bd){ bd = s; best = id; } }
    }
    return best;
  }
}
const pt = (a, i) => [a[3*i], a[3*i+1], a[3*i+2]];
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

// meshes as triangle soups: {sem, size, type, tris: [[v0,v1,v2]] with v = {attr: [...]}}
function soup(name){
  const prim = meshBy[name].listPrimitives()[0], sem = prim.listSemantics(), A = {};
  for (const s of sem){ const a = prim.getAttribute(s); A[s] = {arr: a.getArray(), size: a.getElementSize(), type: a.getArray().constructor}; }
  const idx = prim.getIndices().getArray(), tris = [];
  const vert = v => Object.fromEntries(sem.map(s => [s, Array.from(A[s].arr.subarray(v * A[s].size, (v + 1) * A[s].size))]));
  for (let t = 0; t < idx.length; t += 3) tris.push([vert(idx[t]), vert(idx[t+1]), vert(idx[t+2])]);
  return {name, prim, sem, A, tris};
}
const cen = T => [0, 1, 2].map(k => (T[0].POSITION[k] + T[1].POSITION[k] + T[2].POSITION[k]) / 3);
const nrm = T => { const u = sub(T[1].POSITION, T[0].POSITION), w = sub(T[2].POSITION, T[0].POSITION); const n = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]]; const l = Math.hypot(...n) || 1; return n.map(x => x / l); };
const lerpV = (a, b, f) => Object.fromEntries(Object.keys(a).map(s => [s, a[s].map((x, k) => x + f * (b[s][k] - x))]));
// split triangle by scalar field f (<=0 inside); returns [insideTris, outsideTris]
function cutTri(T, f){
  const v = T.map(x => f(x.POSITION)), ins = v.map(x => x <= 0);
  if (ins.every(Boolean)) return [[T], []];
  if (!ins.some(Boolean)) return [[], [T]];
  const r = [0, 1, 2].find(k => ins[k] !== ins[(k+1)%3] && ins[k] !== ins[(k+2)%3]);
  const a = T[r], b = T[(r+1)%3], c = T[(r+2)%3], fa = v[r], fb = v[(r+1)%3], fc = v[(r+2)%3];
  const ab = lerpV(a, b, fa / (fa - fb)), ac = lerpV(a, c, fa / (fa - fc));
  const lone = [[a, ab, ac]], pair = [[ab, b, c], [ab, c, ac]];
  return ins[r] ? [lone, pair] : [pair, lone];
}


// ---- re-cut the five crown panels along the seams found in the scan ----
const SJ = JSON.parse(readFileSync(seamsFile, 'utf8'));
const poly = (c, y) => c.reduce((s, k) => s * y + k, 0);
const seamAng = (name, y) => { const s = SJ[name]; if (name === 'back') return 180; const yy = Math.min(s.ymax, Math.max(s.ymin, y)); return s.nominal + poly(s.coef, yy); };
const CZ = -0.22, phiDeg = p => Math.atan2(p[0], p[2] - CZ) * 180 / Math.PI;
const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
// panel order around the crown, with the seam after each one (going +phi)
const ORDER = [['crown_panel_4', 'front_R'], ['crown_panel_5', 'side_R'], ['crown_panel_1', 'back'], ['crown_panel_2', 'side_L'], ['crown_panel_3', 'front_L']];
const labelOf = p => {
  const y = p[1], f = phiDeg(p), fl = seamAng('front_L', y), fr = seamAng('front_R', y), sl = seamAng('side_L', y), sr = seamAng('side_R', y);
  if (f >= fl && f < fr) return 'crown_panel_4'; if (f >= fr && f < sr) return 'crown_panel_5'; if (f >= sr) return 'crown_panel_1';
  if (f < sl) return 'crown_panel_2'; return 'crown_panel_3';
};
// signed angular distance to the seam between two neighbouring panels (<= 0 on the first panel's side)
const seamBetween = (a, b) => { for (let i = 0; i < 5; i++){ const [p, s] = ORDER[i], q = ORDER[(i + 1) % 5][0]; if (p === a && q === b) return [s, 1]; if (p === b && q === a) return [s, -1]; } return null; };
const S = Object.fromEntries([...CROWN, 'button'].map(n => [n, soup(n)]));
const btnC = (() => { let s = [0, 0, 0], k = 0; for (const T of S.button.tris) for (const V of T){ s = s.map((x, i) => x + V.POSITION[i]); k++; } return s.map(x => x / k); })();
const out2 = Object.fromEntries(CROWN.map(n => [n, []]));
let kept = 0, moved = 0, cut = 0;
function place(T, from, depth){
  const c = cen(T);
  if (Math.hypot(c[0], c[2] - CZ) < 0.035 || Math.hypot(...sub(c, btnC)) < 0.07){ out2[from].push(T); kept++; return; }   // at the button: unchanged
  const labs = T.map(V => labelOf(V.POSITION));
  if (labs.every(l => l === labs[0])){ out2[labs[0]].push(T); if (labs[0] === from) kept++; else moved++; return; }
  const a = labs[0], b = labs.find(l => l !== a), sb = seamBetween(a, b);
  if (!sb || depth > 2){ out2[labelOf(c)].push(T); return; }
  const [sn, sg] = sb, f = p => sg * wrap(phiDeg(p) - seamAng(sn, p[1])) * (sn === 'back' ? -1 : 1);
  // f<=0 means panel on the low-phi side of the seam
  const lowSide = sg === 1 ? a : b, highSide = sg === 1 ? b : a;
  const g = p => wrap(phiDeg(p) - seamAng(sn, p[1]));
  const [lo, hi] = cutTri(T, p => g(p));
  cut++;
  for (const X of lo) place(X, from, depth + 1);
  for (const X of hi) place(X, from, depth + 1);
}
for (const n of CROWN) for (const T of S[n].tris) place(T, n, 0);
console.log(`panels re-cut: kept ${kept}, moved ${moved}, triangles split ${cut}`);
for (const n of CROWN){
  const D = S[n], o = Object.fromEntries(D.sem.map(s => [s, []]));
  for (const T of out2[n]) for (const V of T) for (const s of D.sem) o[s].push(...V[s]);
  for (const s of D.sem) D.prim.getAttribute(s).setArray(new D.A[s].type(o[s]));
  const nv = o.POSITION.length / 3;
  D.prim.getIndices().setArray(nv > 65535 ? Uint32Array.from({length: nv}, (_, i) => i) : Uint16Array.from({length: nv}, (_, i) => i));
  console.log(n, D.tris.length, '->', out2[n].length);
}
const {weld} = await import('@gltf-transform/functions');
await doc.transform(weld());
await io.write(out, doc);
console.log('wrote', out);
