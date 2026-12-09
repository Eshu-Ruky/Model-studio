// Brim ends: taper the edge binding into the brim, and give the brim colour to any underbrim that shows from above.
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import * as THREE from 'three';import {MeshBVH, acceleratedRaycast} from 'three-mesh-bvh';
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const [,, src, out] = process.argv, env = (k, d) => +(process.env[k] ?? d);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(src), root = doc.getRoot();
const meshBy = Object.fromEntries(root.listMeshes().map(m => [m.getName(), m]));
const CZ = -0.22, phiOf = (x, z) => Math.atan2(x, z - CZ);
// 1. continue the binding along the brim's rear edge until it meets the crown, and trim the brim to it
{
  const pr = meshBy.brim_edge.listPrimitives()[0], P = pr.getAttribute('POSITION').getArray();
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < P.length; i += 3){ const f = phiOf(P[i], P[i+2]); lo = Math.min(lo, f); hi = Math.max(hi, f); }
  const ring = f0 => { const pts = []; for (let i = 0; i < P.length; i += 3) if (Math.abs(phiOf(P[i], P[i+2]) - f0) < 0.005) pts.push([P[i], P[i+1], P[i+2]]); const c = [0, 1, 2].map(k => pts.reduce((t, q) => t + q[k], 0) / pts.length); const rad = pts.reduce((t, q) => t + Math.hypot(q[0]-c[0], q[1]-c[1], q[2]-c[2]), 0) / pts.length; const ro = [c[0], 0, c[2] - CZ], rl = Math.hypot(ro[0], ro[2]); let ha = 0, hb = 0; for (const q of pts){ ha = Math.max(ha, Math.abs(((q[0]-c[0]) * ro[0] + (q[2]-c[2]) * ro[2]) / rl)); hb = Math.max(hb, Math.abs(q[1]-c[1])); } return {c, rad, ha, hb}; };
  const crownPts = []; for (let i = 1; i <= 5; i++){ const Q = meshBy['crown_panel_' + i].listPrimitives()[0].getAttribute('POSITION').getArray(); for (let j = 0; j < Q.length; j += 3) if (Q[j+1] < -0.24) crownPts.push([phiOf(Q[j], Q[j+2]), Math.hypot(Q[j], Q[j+2] - CZ), Q[j+1]]); }
  const crownR = f => { let r = 0; for (const [g, rr] of crownPts) if (Math.abs(g - f) < 0.02) r = Math.max(r, rr); return r; };
  const crownBaseY = f => { let y = Infinity; for (const [g, , yy] of crownPts) if (Math.abs(g - f) < 0.02) y = Math.min(y, yy); return y; };
  const brimTris = nm => { const q = meshBy[nm].listPrimitives()[0]; return {q, Q: q.getAttribute('POSITION').getArray(), J: Array.from(q.getIndices().getArray())}; };
  const B = ['brim', 'underbrim'].map(brimTris);
  const pos = [], nor = [], idx = [], SEG = 20, paths = [];
  for (const side of [1, -1]){
    const fE = side > 0 ? hi - 0.012 : lo + 0.012, fB = fE - side * 0.04, E = ring(fE), E0 = ring(fB);
    const pol = c => [phiOf(c[0], c[2]), Math.hypot(c[0], c[2] - CZ), c[1]];
    const [f0, r0, y0] = pol(E.c), [fb, rb, yb] = pol(E0.c), dr = (r0 - rb) / (f0 - fb), dy = (y0 - yb) / (f0 - fb);
    // where the brim's own rear edge reaches the crown: last angle that still has brim outside the crown
    let fM = f0;
    for (let f = f0; side * f < side * f0 + 0.5; f += side * 0.01){ let any = false; for (const {Q} of B) for (let i = 0; i < Q.length && !any; i += 3){ const g = phiOf(Q[i], Q[i+2]); if (Math.abs(g - f) < 0.006 && Math.hypot(Q[i], Q[i+2] - CZ) > crownR(f) + 0.008) any = true; } if (any) fM = f; else break; }
    fM += side * 0.02;
    const rM = crownR(fM) - E.ha * 1.6, L = fM - f0;
    // brim mid-surface height near a plan point
    const brimY = (x, z) => { const ys = []; for (const {Q} of B) for (let i = 0; i < Q.length; i += 3) if (Math.hypot(Q[i] - x, Q[i+2] - z) < 0.012) ys.push(Q[i+1]); if (ys.length < 4) return null; ys.sort((a, b) => a - b); return (ys[Math.floor(ys.length * 0.15)] + ys[Math.floor(ys.length * 0.85)]) / 2; };
    // straight line in plan from the binding end to where the brim's rear edge meets the crown
    const path = [], NS = 40, xM = rM * Math.sin(fM), zM = CZ + rM * Math.cos(fM);
    for (let i = 0; i <= NS; i++){ const t = i / NS, x = E.c[0] + (xM - E.c[0]) * t, z = E.c[2] + (zM - E.c[2]) * t;
      path.push({p: [x, brimY(x, z), z], f: phiOf(x, z), r: Math.hypot(x, z - CZ)}); }
    // heights: straight line from the binding's height, slope fitted to the measured brim surface
    { let St = 0, Sd = 0; path.forEach((q, i) => { if (q.p[1] === null) return; const t = i / (path.length - 1); St += t * t; Sd += t * (q.p[1] - y0); });
      const A = St ? Sd / St : 0, yCap = crownBaseY(fM) - E.hb * 0.2, slope = Math.min(A, yCap - y0);
      path.forEach((q, i) => { q.p[1] = y0 + slope * i / (path.length - 1); }); }
    const yM = path.at(-1).p[1];
    { const pre = []; for (let k = 6; k >= 1; k--){ const g = f0 - side * 0.006 * k, R0 = ring(g); pre.push({p: R0.c, f: g, r: Math.hypot(R0.c[0], R0.c[2] - CZ)}); } path.unshift(...pre); }
    paths.push({side, f0, fM, path, rad: E.ha});
    console.log(`ellipse ${E.ha.toFixed(4)} x ${E.hb.toFixed(4)}`); console.log(`side ${side}: binding continued from ${f0.toFixed(3)} to ${fM.toFixed(3)} rad, r ${r0.toFixed(3)} -> ${rM.toFixed(3)}, y ${y0.toFixed(3)} -> ${yM.toFixed(3)}`);
    // tube
    const rows = [];
    for (let i = 0; i < path.length; i++){
      const a = path[Math.max(0, i - 1)].p, b = path[Math.min(path.length - 1, i + 1)].p, t = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], tl = Math.hypot(...t), T = t.map(x => x / tl);
      let u = [T[2], 0, -T[0]]; const ul = Math.hypot(...u) || 1; u = u.map(x => x / ul); const w = [T[1]*u[2]-T[2]*u[1], T[2]*u[0]-T[0]*u[2], T[0]*u[1]-T[1]*u[0]];
      if (w[1] < 0){ for (let j = 0; j < 3; j++){ w[j] = -w[j]; } } if (u[0] * path[i].p[0] + u[2] * (path[i].p[2] - CZ) < 0) for (let j = 0; j < 3; j++) u[j] = -u[j];
      const row = []; for (let k = 0; k <= SEG; k++){ const an = k / SEG * 2 * Math.PI, ca = Math.cos(an), sa = Math.sin(an); const SH = +(process.env.SHEATH ?? 1.05), off = [0, 1, 2].map(j => u[j] * ca * E.ha * SH + w[j] * sa * E.hb * SH); const nrm0 = [0, 1, 2].map(j => u[j] * ca / E.ha + w[j] * sa / E.hb), nl = Math.hypot(...nrm0); row.push(pos.length / 3); pos.push(...path[i].p.map((v, j) => v + off[j])); nor.push(...nrm0.map(x => x / nl)); }
      rows.push(row);
    }
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < SEG; k++){ const a = rows[i][k], b = rows[i+1][k], c = rows[i][k+1], d = rows[i+1][k+1]; idx.push(a, b, c, b, d, c); }
  }
  // drop the original binding's last bit past the join so the new tube takes over cleanly
  {
    const J = Array.from(pr.getIndices().getArray()), keep = [];
    for (let t = 0; t < J.length; t += 3){ const f = [0, 1, 2].map(k => phiOf(P[3*J[t+k]], P[3*J[t+k]+2])).reduce((x, y) => x + y) / 3; if (paths.some(q => q.side * f > q.side * q.f0 + 0.004)) continue; keep.push(J[t], J[t+1], J[t+2]); }
    const sem = pr.listSemantics(), base = pr.getAttribute('POSITION').getCount();
    for (const s of sem){ const A = pr.getAttribute(s), sz = A.getElementSize(), arr = Array.from(A.getArray());
      for (let v = 0; v < pos.length / 3; v++){ if (s === 'POSITION') arr.push(pos[3*v], pos[3*v+1], pos[3*v+2]); else if (s === 'NORMAL') arr.push(nor[3*v], nor[3*v+1], nor[3*v+2]); else for (let k = 0; k < sz; k++) arr.push(A.getArray()[k]); }
      A.setArray(new (A.getArray().constructor)(arr)); }
    const K = [...keep, ...idx.map(i => i + base)]; pr.getIndices().setArray(base + pos.length / 3 > 65535 ? new Uint32Array(K) : new Uint16Array(K));
  }
  // trim brim and underbrim outside the new edge (in plan), beyond where the old binding ended
  for (const {q, Q, J} of B){
    const keep = []; let cut = 0;
    for (let t = 0; t < J.length; t += 3){
      const c = [0, 1, 2].map(k => (Q[3*J[t]+k] + Q[3*J[t+1]+k] + Q[3*J[t+2]+k]) / 3), f = phiOf(c[0], c[2]), r = Math.hypot(c[0], c[2] - CZ);
      let out = false;
      for (const {side, f0, fM, path, rad} of paths){
        if (side * f <= side * f0) continue;
        if (side * f > side * fM){ if (r > crownR(f) + 0.004) out = true; continue; }
        let bi = 0, bd = Infinity; path.forEach((q, i) => { const d = Math.abs(q.f - f); if (d < bd){ bd = d; bi = i; } }); if (r > path[bi].r + rad * 0.3) out = true;
      }
      if (out) cut++; else keep.push(J[t], J[t+1], J[t+2]);
    }
    q.getIndices().setArray(Q.length / 3 > 65535 ? new Uint32Array(keep) : new Uint16Array(keep));
    console.log(q.getMaterial().getName(), 'triangles trimmed outside the new edge:', cut);
  }
}
// 2. underbrim seen from above -> brim
{
  const scene = new THREE.Group();
  for (const nm of Object.keys(meshBy)){ if (/stitching|lining/.test(nm)) continue; const p = meshBy[nm].listPrimitives()[0], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.getAttribute('POSITION').getArray(), 3)); g.setIndex(new THREE.BufferAttribute(p.getIndices().getArray(), 1)); g.boundsTree = new MeshBVH(g);
    scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({side: THREE.DoubleSide}))); }
  const up = meshBy.underbrim.listPrimitives()[0], P = up.getAttribute('POSITION').getArray(), I = Array.from(up.getIndices().getArray());
  const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
  const dirs = []; for (let i = 0; i < 64; i++){ const y = 1 - (i + 0.5) / 64, r = Math.sqrt(1 - y * y), t = i * 2.39996; if (y > 0.15) dirs.push(new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r)); }
  const vis = []; const c = new THREE.Vector3();
  for (let t = 0; t < I.length / 3; t++){
    c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(new THREE.Vector3(P[3*I[3*t+k]], P[3*I[3*t+k]+1], P[3*I[3*t+k]+2])); c.multiplyScalar(1/3);
    let open = 0; for (const d of dirs){ ray.set(c.clone().addScaledVector(d, 0.0012), d); if (!ray.intersectObject(scene, true).length && ++open >= 2) break; }
    if (open >= 2) vis.push(t);
  }
  const bp = meshBy.brim.listPrimitives()[0], sem = bp.listSemantics(), base = bp.getAttribute('POSITION').getCount(), add = Object.fromEntries(sem.map(s => [s, []]));
  for (const t of vis) for (let k = 0; k < 3; k++){ const v = I[3*t+k]; for (const s of sem){ const B = bp.getAttribute(s), sz = B.getElementSize(), U = up.getAttribute(s); add[s].push(...(U && U.getElementSize() === sz ? U.getArray().slice(v*sz, (v+1)*sz) : B.getArray().slice(0, sz))); } }
  for (const s of sem){ const B = bp.getAttribute(s); B.setArray(new (B.getArray().constructor)([...B.getArray(), ...add[s]])); }
  const J = [...bp.getIndices().getArray(), ...Array.from({length: vis.length * 3}, (_, i) => base + i)];
  bp.getIndices().setArray(base + vis.length * 3 > 65535 ? new Uint32Array(J) : new Uint16Array(J));
  const vs = new Set(vis), keep = []; for (let t = 0; t < I.length / 3; t++) if (!vs.has(t)) keep.push(I[3*t], I[3*t+1], I[3*t+2]);
  up.getIndices().setArray(P.length / 3 > 65535 ? new Uint32Array(keep) : new Uint16Array(keep));
  console.log('underbrim triangles visible from above -> brim:', vis.length);
}
await io.write(out, doc); console.log('wrote', out);
