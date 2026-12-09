// Normalises every NORMAL attribute in place and replaces zero-length normals with the area-weighted normal of the
// triangles around that vertex (or (0,0,1) if there is none). Only the 12 bytes of each changed normal are rewritten,
// so positions, UVs, colours, indices, the JSON chunk and images stay byte-identical. Usage: node normals.mjs in.glb out.glb
import {readFileSync, writeFileSync} from 'node:fs';
const [,,src,out] = process.argv;
const buf = Buffer.from(readFileSync(src));
if (buf.readUInt32LE(0) !== 0x46546C67) throw new Error('not a GLB');
const jsonLen = buf.readUInt32LE(12), J = JSON.parse(buf.slice(20, 20 + jsonLen).toString());
let bin = -1; for (let o = 20 + jsonLen; o + 8 <= buf.length;) { const n = buf.readUInt32LE(o); if (buf.readUInt32LE(o + 4) === 0x004E4942) { bin = o + 8; break; } o += 8 + n; }
if (bin < 0) throw new Error('no BIN chunk');
const accOff = a => bin + (J.bufferViews[a.bufferView].byteOffset || 0) + (a.byteOffset || 0);
const accStride = a => J.bufferViews[a.bufferView].byteStride || 12;
const IDX = {5121: ['readUInt8', 1], 5123: ['readUInt16LE', 2], 5125: ['readUInt32LE', 4]};
let fixed = 0, recomputed = 0, copied = 0, fallback = 0, total = 0;
const seen = new Set();
for (const mesh of J.meshes || []) for (const p of mesh.primitives) {
  if (p.attributes?.NORMAL == null || seen.has(p.attributes.NORMAL)) continue;
  seen.add(p.attributes.NORMAL);
  const na = J.accessors[p.attributes.NORMAL];
  if (na.componentType !== 5126 || na.type !== 'VEC3') throw new Error('NORMAL is not float32 VEC3');
  const nOff = accOff(na), nStride = accStride(na), count = na.count;
  const pa = J.accessors[p.attributes.POSITION], pOff = accOff(pa), pStride = J.bufferViews[pa.bufferView].byteStride || 12;
  // indices
  let idx = null;
  if (p.indices != null) { const ia = J.accessors[p.indices], [fn, sz] = IDX[ia.componentType], io = accOff(ia), st = J.bufferViews[ia.bufferView].byteStride || sz;
    idx = new Uint32Array(ia.count); for (let i = 0; i < ia.count; i++) idx[i] = buf[fn](io + i * st); }
  const getN = i => [0, 1, 2].map(k => buf.readFloatLE(nOff + i * nStride + 4 * k));
  const setN = (i, v) => { for (let k = 0; k < 3; k++) buf.writeFloatLE(v[k], nOff + i * nStride + 4 * k); };
  const pos = i => [0, 1, 2].map(k => buf.readFloatLE(pOff + i * pStride + 4 * k));
  const zero = [];
  for (let i = 0; i < count; i++) {
    total++;
    const v = getN(i), l = Math.hypot(...v);
    if (l === 0 || !Number.isFinite(l)) { zero.push(i); continue; }
    if (l !== 1) { setN(i, v.map(x => x / l)); fixed++; }
  }
  if (zero.length) {
    const want = new Set(zero), sum = new Map(zero.map(i => [i, [0, 0, 0]]));
    const nIdx = idx ? idx.length : count, at = k => idx ? idx[k] : k;
    for (let t = 0; t + 2 < nIdx; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)];
      if (!want.has(a) && !want.has(b) && !want.has(c)) continue;
      const [A, B, C] = [pos(a), pos(b), pos(c)], u = B.map((x, k) => x - A[k]), w = C.map((x, k) => x - A[k]);
      const fn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; // area-weighted face normal
      for (const v of new Set([a, b, c])) if (want.has(v)) { const s = sum.get(v); for (let k = 0; k < 3; k++) s[k] += fn[k]; }
    }
    for (const i of zero) {
      const s = sum.get(i), l = Math.hypot(...s);
      if (l > 0) { setN(i, s.map(x => x / l)); recomputed++; continue; }
      // its triangles are degenerate: borrow the normal of another vertex at the same position
      const pi = pos(i); let got = null;
      for (let j = 0; j < count && !got; j++) { if (j === i) continue; const pj = pos(j);
        if (pj[0] === pi[0] && pj[1] === pi[1] && pj[2] === pi[2]) { const nj = getN(j), lj = Math.hypot(...nj); if (lj > 0 && Number.isFinite(lj)) got = nj.map(x => x / lj); } }
      if (got) { setN(i, got); copied++; } else { setN(i, [0, 0, 1]); fallback++; }
    }
  }
}
writeFileSync(out, buf);
console.log(`normals: ${total} checked, ${fixed} normalised, ${recomputed} zero replaced by recomputed normal, ${copied} zero replaced by the normal of a coincident vertex, ${fallback} zero replaced by (0,0,1)`);
