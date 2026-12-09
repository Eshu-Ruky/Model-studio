// Rebuild the top button as a solid, fabric-covered dome seated into the crown.
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
const [,, src, out] = process.argv, env = (k, d) => +(process.env[k] ?? d), MM = 0.0068;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(src), root = doc.getRoot();
const mesh = n => root.listMeshes().find(m => m.getName() === n);
const B = mesh('button').listPrimitives()[0], BP = B.getAttribute('POSITION').getArray();
let c = [0, 0, 0]; for (let i = 0; i < BP.length; i += 3) for (let k = 0; k < 3; k++) c[k] += BP[i+k] * 3 / BP.length;
// crown surface heights around the button
const crown = []; for (let i = 1; i <= 5; i++){ const P = mesh('crown_panel_' + i).listPrimitives()[0].getAttribute('POSITION').getArray(); for (let j = 0; j < P.length; j += 3){ const dx = P[j] - c[0], dz = P[j+2] - c[2], r = Math.hypot(dx, dz); if (r < 0.12) crown.push([r, Math.atan2(dz, dx), P[j+1]]); } }
const crownY = (r, th) => { let ys = []; for (const [rr, tt, y] of crown){ let dt = Math.abs(tt - th); dt = Math.min(dt, 2 * Math.PI - dt); if (Math.abs(rr - r) < 0.006 && dt < 0.25) ys.push(y); } if (!ys.length) return null; ys.sort((a, b) => b - a); return ys[Math.floor(ys.length * 0.25)]; };
const R = env('R', 7.6 * MM), H = env('H', 4.2 * MM), EDGE = env('EDGE', 1.6 * MM), SINK = env('SINK', 1.2 * MM);
const SEG = 72, pos = [], nor = [], uv = [], idx = [];
// profile: a soft superellipse dome (flat-ish top, fully rounded rim), from the top centre to the rim at the base
const prof = [];
for (let i = 0; i <= 28; i++){ const a = i / 28 * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), e = env('E', 0.55);
  prof.push([R * Math.pow(sa, e), H * Math.pow(ca, e)]); }
prof.push([R * 0.97, -SINK]);
// base height: just under the crown peak, so nothing pokes through
const ring = []; for (let s2 = 0; s2 < 36; s2++){ const th = s2 / 36 * 2 * Math.PI; for (const rr of [R * 0.6, R * 0.85, R]) { const y = crownY(rr, th); if (y !== null) ring.push(y); } }
ring.sort((a, b) => a - b); const BASE = ring[Math.floor(ring.length * 0.5)];
let rows = [];
for (let s = 0; s <= SEG; s++){
  const th = s / SEG * 2 * Math.PI, base = BASE, row = [];
  for (const [r, h] of prof){ const y = base + h; row.push(pos.length / 3); pos.push(c[0] + r * Math.cos(th), y, c[2] + r * Math.sin(th)); uv.push(0.5 + r / R * 0.5 * Math.cos(th), 0.5 + r / R * 0.5 * Math.sin(th)); nor.push(0, 0, 0); }
  rows.push(row);
}
for (let s = 0; s < SEG; s++) for (let k = 0; k + 1 < prof.length; k++){ const a = rows[s][k], b = rows[s+1][k], d = rows[s][k+1], e = rows[s+1][k+1]; idx.push(a, b, d, b, e, d); }
// smooth normals from faces, oriented outward/up
for (let t = 0; t < idx.length; t += 3){ const [a, b, d] = [idx[t], idx[t+1], idx[t+2]], A = pos.slice(3*a, 3*a+3), Bv = pos.slice(3*b, 3*b+3), D = pos.slice(3*d, 3*d+3);
  const u = Bv.map((x, i) => x - A[i]), w = D.map((x, i) => x - A[i]), n = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]]; for (const v of [a, b, d]) for (let k = 0; k < 3; k++) nor[3*v+k] += n[k]; }
let flip = 0; for (let v = 0; v < pos.length / 3; v++){ const l = Math.hypot(nor[3*v], nor[3*v+1], nor[3*v+2]) || 1; for (let k = 0; k < 3; k++) nor[3*v+k] /= l; }
if (nor[1] < 0){ for (let i = 0; i < nor.length; i++) nor[i] = -nor[i]; for (let t = 0; t < idx.length; t += 3){ const x = idx[t+1]; idx[t+1] = idx[t+2]; idx[t+2] = x; } flip = 1; }
// average the seam column
// press the crown down under the button so its peak can't poke through
let pressed = 0;
for (let i = 1; i <= 5; i++){ const pr = mesh('crown_panel_' + i).listPrimitives()[0], A = pr.getAttribute('POSITION'), P = A.getArray();
  for (let j = 0; j < P.length; j += 3){ const r = Math.hypot(P[j] - c[0], P[j+2] - c[2]); if (r > R * 1.15) continue; const lim = BASE - SINK * 0.5 + (r > R ? (r - R) / (R * 0.15) * SINK : 0); if (P[j+1] > lim){ P[j+1] = lim; pressed++; } }
  A.setArray(P); }
for (const nm of ['crown_stitching', 'crown_lining']){ const pr = mesh(nm)?.listPrimitives()[0]; if (!pr) continue; const A = pr.getAttribute('POSITION'), P = A.getArray();
  for (let j = 0; j < P.length; j += 3){ const r = Math.hypot(P[j] - c[0], P[j+2] - c[2]); if (r < R * 1.1 && P[j+1] > BASE - SINK){ P[j+1] = BASE - SINK - (nm === 'crown_lining' ? 0.003 : 0); pressed++; } } A.setArray(P); }
console.log('crown/stitch/lining vertices pressed under the button:', pressed, '| base', BASE.toFixed(4));
const buf = root.listBuffers()[0], mat = B.getMaterial();
mat.setBaseColorTexture(null).setRoughnessFactor(0.85);
const prim = doc.createPrimitive().setMaterial(mat)
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buf));
const m = mesh('button'); m.removePrimitive(B); B.listAttributes().forEach(a => a.dispose()); B.getIndices()?.dispose(); B.dispose(); m.addPrimitive(prim);
console.log('button centre', c.map(x => x.toFixed(4)).join(','), '| radius', R.toFixed(4), 'height', H.toFixed(4), '| flipped', flip);
await io.write(out, doc); console.log('wrote', out);
