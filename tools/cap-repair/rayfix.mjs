// Lining triangles that can be seen from outside through holes in the crown take the colour of the nearest panel.
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import * as THREE from 'three';import {MeshBVH, acceleratedRaycast} from 'three-mesh-bvh';
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const [,, src, out] = process.argv, env = (k, d) => +(process.env[k] ?? d);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(src), root = doc.getRoot();
const meshBy = Object.fromEntries(root.listMeshes().map(m => [m.getName(), m]));
const CROWN = [1, 2, 3, 4, 5].map(i => 'crown_panel_' + i);
const geomOf = n => { const p = meshBy[n].listPrimitives()[0], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.getAttribute('POSITION').getArray(), 3)); g.setIndex(new THREE.BufferAttribute(p.getIndices().getArray(), 1)); return g; };
// occluders: everything except the lining and thread
const occ = Object.keys(meshBy).filter(n => !/lining|stitching/.test(n));
const scene = new THREE.Group();
for (const n of occ){ const g = geomOf(n); g.boundsTree = new MeshBVH(g); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({side: THREE.DoubleSide})); m.name = n; scene.add(m); }
const lp = meshBy.crown_lining.listPrimitives()[0], P = lp.getAttribute('POSITION').getArray(), I = Array.from(lp.getIndices().getArray());
const ray = new THREE.Raycaster(); ray.firstHitOnly = true;
// view directions: a sphere of camera directions; a lining triangle is "exposed" if a ray toward a camera escapes
const dirs = []; const ND = env('ND', 96);
for (let i = 0; i < ND; i++){ const y = 1 - 2 * (i + 0.5) / ND, r = Math.sqrt(1 - y * y), t = i * Math.PI * (3 - Math.sqrt(5)); dirs.push(new THREE.Vector3(Math.cos(t) * r, y, Math.sin(t) * r)); }
const exposed = new Set(); const c = new THREE.Vector3();
const ZB = env('ZBACK', -0.45);   // the back opening: lining seen through it is meant to be seen
for (let t = 0; t < I.length / 3; t++){
  c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(new THREE.Vector3(P[3*I[3*t+k]], P[3*I[3*t+k]+1], P[3*I[3*t+k]+2])); c.multiplyScalar(1/3);
  if (c.z < ZB || c.y < -0.28) continue;
  if (Math.hypot(c.x, c.z + 0.217) < env('BTN_EX', 0) && c.y > 0.35) continue;
  const radial = new THREE.Vector3(c.x, 0, c.z + 0.22).normalize(), up = c.y > 0.3;
  let open = 0;
  for (const d of dirs){
    if (d.y < -0.1) continue;                                  // not from underneath (the inside is seen from there)
    if (!up && d.dot(radial) < 0.3) continue;                  // walls: only from outside the wall
    if (d.z < -0.3 && c.z < -0.2) continue;                    // not looking in through the back opening
    ray.set(c.clone().addScaledVector(d, 0.0015), d);
    const h = ray.intersectObject(scene, true);
    if (!h.length){ open++; if (open >= env('MINOPEN', 2)) break; }
  }
  if (open >= env('MINOPEN', 2)) exposed.add(t);
}
console.log('lining triangles visible from outside:', exposed.size);
// move them to the nearest crown panel (by centroid distance)
const panels = CROWN.map(n => { const p = meshBy[n].listPrimitives()[0]; return {n, p, P: p.getAttribute('POSITION').getArray()}; });
const nearestPanel = q => { let best = null, bd = Infinity; for (const S of panels){ const A = S.P; for (let v = 0; v < A.length; v += 9){ const d = (A[v]-q[0])**2 + (A[v+1]-q[1])**2 + (A[v+2]-q[2])**2; if (d < bd){ bd = d; best = S; } } } return best; };
const moves = new Map();
for (const t of exposed){ const q = [0, 1, 2].map(k => (P[3*I[3*t]+k] + P[3*I[3*t+1]+k] + P[3*I[3*t+2]+k]) / 3); const S = nearestPanel(q); (moves.get(S) ?? moves.set(S, []).get(S)).push(t); }
const lsem = lp.listSemantics();
for (const [S, tris] of moves){
  const sem = S.p.listSemantics(), base = S.P.length / 3, add = Object.fromEntries(sem.map(s => [s, []]));
  for (const t of tris) for (let k = 0; k < 3; k++){ const v = I[3*t+k];
    for (const s of sem){ const A = S.p.getAttribute(s), sz = A.getElementSize(), L = lp.getAttribute(s);
      if (L && L.getElementSize() === sz && !s.startsWith('TEXCOORD')) add[s].push(...L.getArray().slice(v * sz, (v + 1) * sz)); else add[s].push(...A.getArray().slice(0, sz)); } }
  for (const s of sem){ const A = S.p.getAttribute(s); A.setArray(new (A.getArray().constructor)([...A.getArray(), ...add[s]])); }
  const nv = base + tris.length * 3, J = [...S.p.getIndices().getArray(), ...Array.from({length: tris.length * 3}, (_, i) => base + i)];
  S.p.getIndices().setArray(nv > 65535 ? new Uint32Array(J) : new Uint16Array(J));
}
const keep = []; for (let t = 0; t < I.length / 3; t++) if (!exposed.has(t)) keep.push(I[3*t], I[3*t+1], I[3*t+2]);
lp.getIndices().setArray(P.length / 3 > 65535 ? new Uint32Array(keep) : new Uint16Array(keep));
await io.write(out, doc); console.log('wrote', out);
