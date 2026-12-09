// Third repair pass for the strapback cap.
//  A. Eyelets: the coloured ring is re-centred on each vent hole (cut along a true circle).
//  B. Crown edge visible under the brim joins the underbrim.
//  C. Crown/binding spikes that stick out over the strap join the strap.
// usage: node fix3.mjs in.glb out.glb eyes.json   (uncompressed input)
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {readFileSync} from 'node:fs';

const [,, src, out, eyesFile] = process.argv;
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

const S = Object.fromEntries([...CROWN, 'eyelets', 'underbrim', 'adjustment_strip', 'back_arch_binding'].map(n => [n, soup(n)]));
const incoming = Object.fromEntries(Object.keys(S).map(n => [n, []]));   // triangles (from any soup) to add to n
const crownTriGrid = () => { const g = new Grid(0.02); for (const n of CROWN) for (const T of S[n].tris) g.add(cen(T), n); return g; };

// ---------- A. eyelets ----------
{
  const eyes = JSON.parse(readFileSync(eyesFile, 'utf8'));
  // hole rim: boundary vertices of the eyelet mesh close to each centre
  const E = S.eyelets, key = p => p.map(x => Math.round(x * 1e5)).join(','), ec = new Map(), pos = new Map();
  for (const T of E.tris) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]){
    const ka = key(T[a].POSITION), kb = key(T[b].POSITION); pos.set(ka, T[a].POSITION); pos.set(kb, T[b].POSITION);
    const k = ka < kb ? ka + '|' + kb : kb + '|' + ka; ec.set(k, (ec.get(k) || 0) + 1);
  }
  const bverts = new Set(); for (const [k, c] of ec) if (c === 1) k.split('|').forEach(v => bverts.add(v));
  const holes = eyes.map(e => {
    const n = e.n, tan = p => { const d = sub(p, e.c); const h = dot(d, n); return d.map((x, i) => x - h * n[i]); };
    const rim = [...bverts].map(k => pos.get(k)).filter(p => Math.hypot(...tan(p)) < e.rmed * 0.75);
    const hc = [0, 1, 2].map(i => rim.reduce((s, p) => s + p[i], 0) / rim.length);
    const tanH = p => { const d = sub(p, hc); const h = dot(d, n); return [d.map((x, i) => x - h * n[i]), h]; };
    const rh = rim.reduce((s, p) => s + Math.hypot(...tanH(p)[0]), 0) / rim.length;
    const off = Math.hypot(...tan(hc));
    return {n, hc, rh, tanH, off, rimN: rim.length};
  });
  const rMed = [...holes].map(h => h.rh).sort((a, b) => a - b)[holes.length >> 1]; holes.forEach(h => h.rh = rMed); // same size for every eyelet
  const RING = env('RING', 2.4);
  for (const h of holes) console.log(`eyelet hole r=${h.rh.toFixed(4)} rim verts ${h.rimN} | old colour centre was ${(h.off * 1000).toFixed(1)}e-3 off | ring radius ${(h.rh * RING).toFixed(4)}`);
  const field = p => { let best = 1; for (const h of holes){ const [t, z] = h.tanH(p); if (Math.abs(z) > 0.03) continue; best = Math.min(best, Math.hypot(...t) - h.rh * RING); } return best; };
  const cg = crownTriGrid();
  // eyelet pieces outside the ring -> crown; crown pieces inside the ring -> eyelets
  const keepE = []; let toCrown = 0, toEye = 0;
  for (const T of E.tris){ const [i, o] = cutTri(T, field); keepE.push(...i); for (const X of o){ const n = cg.nearest(cen(X), 0.1) || 'crown_panel_1'; incoming[n].push([E, X]); toCrown++; } }
  E.tris = keepE;
  for (const n of CROWN){
    const keep = [];
    for (const T of S[n].tris){
      const c = cen(T); if (!holes.some(h => Math.hypot(...sub(c, h.hc)) < h.rh * RING + 0.02)){ keep.push(T); continue; }
      const [i, o] = cutTri(T, field); keep.push(...o); for (const X of i){ incoming.eyelets.push([S[n], X]); toEye++; }
    }
    S[n].tris = keep;
  }
  console.log('eyelets: pieces to crown', toCrown, '| crown pieces to eyelets', toEye);

  // smooth the scan's off-centre eyelet bump into the crown surface, then add a clean raised ring
  const FLAT_IN = env('FLAT_IN', 0.04), FLAT_OUT = env('FLAT_OUT', 0.052), RING_H = env('RING_H', 0.0045);
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]], norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  const allVerts = names => { const out = []; for (const n of names){ for (const T of S[n].tris) out.push(...T); for (const [, T] of incoming[n]) out.push(...T); } return out; };
  const crownVerts = allVerts(CROWN), eyeVerts = allVerts(['eyelets']);
  for (const h of holes){
    const n = norm(h.n), u = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(n, u);
    const loc = p => { const d = sub(p, h.hc); return [dot(d, u), dot(d, v), dot(d, n)]; };
    // least-squares quadratic height field from the crown just outside the bump
    const rows = [], rhs = [];
    for (const V of crownVerts){ const [a, b, z] = loc(V.POSITION), r = Math.hypot(a, b); if (r > FLAT_OUT && r < FLAT_OUT + 0.025 && Math.abs(z) < 0.03){ rows.push([1, a, b, a*a, a*b, b*b]); rhs.push(z); } }
    const N = 6, AtA = Array.from({length: N}, () => new Float64Array(N)), Atb = new Float64Array(N);
    rows.forEach((r, k) => { for (let i = 0; i < N; i++){ Atb[i] += r[i] * rhs[k]; for (let j = 0; j < N; j++) AtA[i][j] += r[i] * r[j]; } });
    for (let i = 0; i < N; i++) AtA[i][i] += 1e-10;
    for (let c = 0; c < N; c++){ for (let r = 0; r < N; r++) if (r !== c){ const f = AtA[r][c] / AtA[c][c]; for (let q = c; q < N; q++) AtA[r][q] -= f * AtA[c][q]; Atb[r] -= f * Atb[c]; } }
    const w = Array.from(Atb, (x, i) => x / AtA[i][i]);
    const H = (a, b) => w[0] + w[1]*a + w[2]*b + w[3]*a*a + w[4]*a*b + w[5]*b*b;
    const Hn = (a, b) => norm(n.map((x, i) => x - (w[1] + 2*w[3]*a + w[4]*b) * u[i] - (w[2] + w[4]*a + 2*w[5]*b) * v[i]));
    let moved = 0;
    const flatten = (V, lift) => {
      const [a, b, z] = loc(V.POSITION), r = Math.hypot(a, b);
      if (r > FLAT_OUT || Math.abs(z) > 0.025) return;
      let t = r <= FLAT_IN ? 1 : (FLAT_OUT - r) / (FLAT_OUT - FLAT_IN); t = t * t * (3 - 2 * t);
      const z2 = z + t * (H(a, b) + lift - z);
      V.POSITION = [0, 1, 2].map(i => h.hc[i] + a * u[i] + b * v[i] + z2 * n[i]);
      if (V.NORMAL){ const sn = Hn(a, b); V.NORMAL = norm(V.NORMAL.map((x, i) => x + t * (sn[i] - x))); }
      moved++;
    };
    crownVerts.forEach(V => flatten(V, 0)); eyeVerts.forEach(V => flatten(V, 0.0004));
    // raised ring: half-torus from the hole edge to the ring radius
    const r0 = h.rh, r1 = h.rh * RING, rc = (r0 + r1) / 2, ra = (r1 - r0) / 2, SEG = 64, PRO = 12, grid = [];
    for (let i = 0; i <= SEG; i++){
      const th = i / SEG * 2 * Math.PI, ct = Math.cos(th), st = Math.sin(th), row = [];
      for (let j = 0; j <= PRO; j++){
        const ph = j / PRO * Math.PI, rr = rc + ra * Math.cos(ph), a = rr * ct, b = rr * st, z = H(a, b) + 0.0004 + RING_H * Math.sin(ph);
        const sn = Hn(a, b), radial = norm([0, 1, 2].map(k => ct * u[k] + st * v[k]));
        const nr = Math.cos(ph) / ra, nh = Math.sin(ph) / RING_H, nl = Math.hypot(nr, nh);
        row.push({POSITION: [0, 1, 2].map(k => h.hc[k] + a * u[k] + b * v[k] + z * n[k]), NORMAL: norm([0, 1, 2].map(k => (nr / nl) * radial[k] + (nh / nl) * sn[k]))});
      }
      grid.push(row);
    }
    for (let i = 0; i < SEG; i++) for (let j = 0; j < PRO; j++){
      const A = grid[i][j], B = grid[i+1][j], C = grid[i+1][j+1], D = grid[i][j+1];
      incoming.eyelets.push([{}, [A, B, C]], [{}, [A, C, D]]);
    }
    // backing disc in crown colour just under the surface, so no gap shows around the ring
    {
      const cg2 = crownTriGrid(), panel = cg2.nearest(h.hc, 0.1) || 'crown_panel_1', D = [];
      for (let i = 0; i <= SEG; i++){ const th = i / SEG * 2 * Math.PI, row = [];
        for (const rr of [r0, (r0 + FLAT_OUT) / 2, FLAT_OUT]){ const a = rr * Math.cos(th), b = rr * Math.sin(th), z = H(a, b) - 0.0007;
          row.push({POSITION: [0, 1, 2].map(k => h.hc[k] + a * u[k] + b * v[k] + z * n[k]), NORMAL: Hn(a, b)}); }
        D.push(row); }
      for (let i = 0; i < SEG; i++) for (let j = 0; j < 2; j++){ const A = D[i][j], B = D[i+1][j], C = D[i+1][j+1], E2 = D[i][j+1]; incoming[panel].push([{}, [A, C, B]], [{}, [A, E2, C]]); }
    }
    console.log(`eyelet: flattened ${moved} vertices, ring ${r0.toFixed(4)}..${r1.toFixed(4)}`);
  }
}

// ---------- B. crown fabric below the brim top, over the underbrim -> underbrim ----------
{
  const soupB = soup('brim'), ux = new Map(), bx = new Map(), H = 0.01;
  const k2 = (x, z) => Math.floor(x / H) + ',' + Math.floor(z / H);
  for (const T of S.underbrim.tris){ const c = cen(T); ux.set(k2(c[0], c[2]), 1); }
  for (const T of soupB.tris){ const c = cen(T); if (nrm(T)[1] > 0.5){ const k = k2(c[0], c[2]); (bx.get(k) ?? bx.set(k, []).get(k)).push(c[1]); } }
  const near = (m, x, z, r) => { const i0 = Math.floor(x / H), j0 = Math.floor(z / H); let out = []; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++){ const v = m.get((i0+i) + ',' + (j0+j)); if (v) out = out.concat(v === 1 ? [1] : v); } return out; };
  const top = (x, z) => { const ys = near(bx, x, z, 2); if (!ys.length) return null; ys.sort((a, b) => a - b); return ys[ys.length >> 1]; };
  let k = 0;
  for (const n of CROWN){
    const keep = [];
    for (const T of S[n].tris){
      const c = cen(T);
      if (c[1] < -0.12 && near(ux, c[0], c[2], 1).length){ const t = top(c[0], c[2]); if (t !== null && c[1] < t - env('UNDER_DY', 0.003)){ incoming.underbrim.push([S[n], T]); k++; continue; } }
      keep.push(T);
    }
    S[n].tris = keep;
  }
  // inward-facing crown fabric at the bottom of the front, right by the underbrim (seen from inside the cap)
  const ug = new Grid(0.01); for (const T of S.underbrim.tris) ug.add(cen(T), 1);
  let kIn = 0;
  for (const n of CROWN){
    const keep = [];
    for (const T of S[n].tris){
      const c = cen(T), nn = nrm(T), rad = [c[0], 0, c[2] + 0.22], rl = Math.hypot(...rad) || 1;
      if (c[1] < -0.15 && c[2] > 0.05 && dot(nn, rad) / rl < -0.3 && ug.nearest(c, env("INNER_R", 0.03)) !== null){ incoming.underbrim.push([S[n], T]); kIn++; }
      else keep.push(T);
    }
    S[n].tris = keep;
  }
  console.log('crown fabric below the brim top -> underbrim:', k, '| inward-facing at the front -> underbrim:', kIn);
}

// ---------- C. straight crown edge beside the strap; the spikes join the strap ----------
{
  const backParts = [...CROWN, 'back_arch_binding'], Y0 = env('STRAP_Y0', -0.30), Y1 = env('STRAP_Y1', -0.165);
  let k = 0;
  for (const side of [-1, 1]){
    // per 4 mm row, the innermost crown/binding x on this side; the edge is the typical (median) row value
    const rows = new Map();
    for (const n of backParts) for (const T of S[n].tris){ const c = cen(T); if (c[2] > -0.6 || c[1] < Y0 || c[1] > Y1 || Math.sign(c[0]) !== side) continue; const r = Math.floor(c[1] / 0.004); rows.set(r, Math.min(rows.get(r) ?? 9, Math.abs(c[0]))); }
    const vals = [...rows.values()].sort((a, b) => a - b), edge = vals[Math.floor(vals.length * env('EDGE_Q', 0.7))];
    const f = p => (p[2] > -0.6 || p[1] < Y0 || p[1] > Y1 || Math.sign(p[0]) !== side) ? -1 : edge - Math.abs(p[0]);   // <=0 keep
    for (const n of backParts){
      const keep = [];
      for (const T of S[n].tris){
        const c = cen(T); if (c[2] > -0.6 || c[1] < Y0 - 0.01 || c[1] > Y1 + 0.01 || Math.sign(c[0]) !== side){ keep.push(T); continue; }
        const [i, o] = cutTri(T, f); keep.push(...i); for (const X of o){ incoming.adjustment_strip.push([S[n], X]); k++; }
      }
      S[n].tris = keep;
    }
    console.log(`strap side ${side}: crown edge at |x| = ${edge.toFixed(4)} (rows ${vals.length})`);
  }
  console.log('spike pieces -> strap:', k);
}

// ---------- write back ----------
const vg = {};
const vertGrid = n => { if (vg[n]) return vg[n]; const g = new Grid(0.01), P = S[n].A.POSITION.arr; for (let v = 0; v < P.length / 3; v += 1) g.add(pt(P, v), v); return vg[n] = g; };
for (const n of Object.keys(S)){
  const D = S[n], out = Object.fromEntries(D.sem.map(s => [s, []]));
  const put = (V, from) => {
    let near = null;
    for (const s of D.sem){
      const sz = D.A[s].size;
      if (from === D || (V[s] && !s.startsWith('TEXCOORD'))) out[s].push(...V[s].slice(0, sz));
      else { near ??= vertGrid(n).nearest(V.POSITION, 0.1) ?? 0; out[s].push(...D.A[s].arr.subarray(near * sz, (near + 1) * sz)); }
    }
  };
  for (const T of D.tris) for (const V of T) put(V, D);
  for (const [from, T] of incoming[n]) for (const V of T) put(V, from);
  for (const s of D.sem) D.prim.getAttribute(s).setArray(new D.A[s].type(out[s]));
  const nv = out.POSITION.length / 3;
  D.prim.getIndices().setArray(nv > 65535 ? Uint32Array.from({length: nv}, (_, i) => i) : Uint16Array.from({length: nv}, (_, i) => i));
}
// merge duplicate vertices so files stay small
const {weld} = await import('@gltf-transform/functions');
await doc.transform(weld());
await io.write(out, doc);
console.log('wrote', out);
