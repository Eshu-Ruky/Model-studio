// Third repair pass for the strapback cap.
//  A. Eyelets: the coloured ring is re-centred on each vent hole (cut along a true circle).
//  B. Crown edge visible under the brim joins the underbrim.
//  C. Crown/binding spikes that stick out over the strap join the strap.
// usage: node fix3.mjs in.glb out.glb eyes.json   (uncompressed input)
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {readFileSync} from 'node:fs';

const [,, src, out] = process.argv;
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


const S = Object.fromEntries([...CROWN, 'crown_lining', 'crown_stitching', 'brim', 'underbrim', 'brim_edge'].map(n => [n, soup(n)]));
const vgrid = names => { const g = new Grid(0.005); for (const n of names) for (const T of S[n].tris) for (const V of T) g.add(V.POSITION, n); return g; };
// 1. stray scan stitches over the brim: drop crown-stitch triangles close to the brim and not on the crown
{
  const bg = vgrid(['brim', 'brim_edge', 'underbrim']), cg = vgrid(CROWN);
  const keep = []; let k = 0;
  for (const T of S.crown_stitching.tris){ const c = cen(T); if (c[1] < -0.12 && cg.nearest(c, env('CR', 0.012)) === null){ k++; continue; } keep.push(T); }
  S.crown_stitching.tris = keep; console.log('stray stitches removed from the brim:', k);
}
// 2. lining behind each panel seam (seen through the scan's hairline slits) takes the crown colour
{
  const SJ = JSON.parse(readFileSync(process.argv[4], 'utf8'));
  const poly = (c, y) => c.reduce((s2, k) => s2 * y + k, 0), CZ = -0.22;
  const seamAng = (nm, y) => nm === 'back' ? 180 : SJ[nm].nominal + poly(SJ[nm].coef, Math.min(SJ[nm].ymax, Math.max(SJ[nm].ymin, y)));
  const near = Object.fromEntries(CROWN.map(n => { const g = new Grid(0.01); for (const T of S[n].tris) g.add(cen(T), 1); return [n, g]; }));
  const HALF = env('HALF', 0.007), add = Object.fromEntries(CROWN.map(n => [n, []])), keep = []; let k = 0;
  for (const T of S.crown_lining.tris){
    const c = cen(T), r = Math.hypot(c[0], c[2] - CZ), ph = Math.atan2(c[0], c[2] - CZ) * 180 / Math.PI;
    if (r < env('RMIN', 0.12) || c[1] < -0.3){ keep.push(T); continue; }
    const hit = ['front_L', 'front_R', 'side_L', 'side_R', 'back'].some(nm => { let d = Math.abs(((ph - seamAng(nm, c[1])) % 360 + 540) % 360 - 180); return d * Math.PI / 180 * r < HALF; });
    if (!hit){ keep.push(T); continue; }
    let bn = null; for (const rr of [0.02, 0.04, 0.08]){ for (const n of CROWN) if (near[n].nearest(c, rr) !== null){ bn = n; break; } if (bn) break; }
    if (!bn){ keep.push(T); continue; }
    add[bn].push(T); k++;
  }
  S.crown_lining.tris = keep; for (const n of CROWN) incomingPush(n, add[n]);
  console.log('lining strips behind seams -> crown:', k);
}
// 3. lining poking out through the crown: push it back inside, 2.5 mm under the shell
{
  const pts = [], nrmS = [], g = new Grid(0.008);
  for (const n of CROWN) for (const T of S[n].tris){ const c = cen(T); let nn = nrm(T); const out = [c[0], c[1] + 0.15, c[2] + 0.22]; if (dot(nn, out) < 0) nn = nn.map(x => -x); g.add(c, pts.length); pts.push(c); nrmS.push(nn); }
  let moved = 0; const D = env('INSET', 0.0025);
  for (const T of S.crown_lining.tris) for (const V of T){
    const i = g.nearest(V.POSITION, 0.02); if (i === null) continue;
    const h = dot(sub(V.POSITION, pts[i]), nrmS[i]);
    if (h > -D){ V.POSITION = V.POSITION.map((x, k) => x - (h + D) * nrmS[i][k]); moved++; }
  }
  console.log('lining vertices pushed back inside the crown:', moved);
}
function incomingPush(n, tris){ (S[n].extra ??= []).push(...tris.map(T => [S.crown_lining, T])); }
const vgr = {};
const vertGrid = n => { if (vgr[n]) return vgr[n]; const g = new Grid(0.01), P = S[n].A.POSITION.arr; for (let v = 0; v < P.length / 3; v++) g.add(pt(P, v), v); return vgr[n] = g; };
for (const n of [...CROWN, 'crown_lining', 'crown_stitching']){
  const D = S[n], o = Object.fromEntries(D.sem.map(s => [s, []]));
  const put = (V, from) => { let near = null; for (const s of D.sem){ const sz = D.A[s].size; if (from === D || (V[s] && !s.startsWith('TEXCOORD'))) o[s].push(...V[s].slice(0, sz)); else { near ??= vertGrid(n).nearest(V.POSITION, 0.1) ?? 0; o[s].push(...D.A[s].arr.subarray(near * sz, (near + 1) * sz)); } } };
  for (const T of D.tris) for (const V of T) put(V, D);
  for (const [from, T] of D.extra || []) for (const V of T) put(V, from);
  for (const s of D.sem) D.prim.getAttribute(s).setArray(new D.A[s].type(o[s]));
  const nv = o.POSITION.length / 3; D.prim.getIndices().setArray(nv > 65535 ? Uint32Array.from({length: nv}, (_, i) => i) : Uint16Array.from({length: nv}, (_, i) => i));
}
const {weld} = await import('@gltf-transform/functions'); await doc.transform(weld());
await io.write(out, doc); console.log('wrote', out);
