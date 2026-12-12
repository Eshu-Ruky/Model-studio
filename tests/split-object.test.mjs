// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure <split-object> and <glb-bytes> blocks of src/editor.html in Node:
// detects shared-material meshes, generates unique split names, and verifies lossless GLB material cloning.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const splitCode = editor.match(/\/\/ <split-object>[^\n]*\n([\s\S]*?)\/\/ <\/split-object>/)[1];
const {countSharedMaterialMeshes, uniqueSplitName} =
  new Function(splitCode + '\nreturn {countSharedMaterialMeshes, uniqueSplitName};')();

const glbCode = editor.match(/\/\/ <glb-bytes>[^\n]*\n([\s\S]*?)\/\/ <\/glb-bytes>/)[1];
const {glbParts, patchGLB} = new Function(glbCode + '\nreturn {glbParts, patchGLB};')();

const sha = b => createHash('sha256').update(b).digest('hex');
const pad = (u, fill) => { const n = (4 - u.length % 4) % 4; return Buffer.concat([u, Buffer.alloc(n, fill)]); };
function makeGLB(json, bin){
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20), b = bin && pad(Buffer.from(bin), 0);
  const total = 12 + 8 + j.length + (b ? 8 + b.length : 0), out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546C67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4E4F534A, 16); j.copy(out, 20);
  if (b){ const o = 20 + j.length; out.writeUInt32LE(b.length, o); out.writeUInt32LE(0x004E4942, o + 4); b.copy(out, o + 8); }
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}

test('countSharedMaterialMeshes detects meshes sharing a material and ignores unique materials', () => {
  const mShared = {name: 'Mat'}, mSolo = {name: 'Solo'};
  const res1 = countSharedMaterialMeshes([
    {mesh: {name: 'Body'}, materials: [mShared]},
    {mesh: {name: 'Handle'}, materials: [mShared]},
    {mesh: {name: 'Badge'}, materials: [mSolo]},
  ]);
  assert.equal(res1.sharedCount, 2);
  assert.equal(res1.meshCount, 3);
  assert.equal(res1.sharedMats.has(mShared), true);
  assert.equal(res1.sharedMats.has(mSolo), false);

  const res2 = countSharedMaterialMeshes([
    {mesh: {name: 'A'}, materials: [mShared, mShared]}, // repeated on same mesh, not shared across meshes
    {mesh: {name: 'B'}, materials: [mSolo]},
  ]);
  assert.equal(res2.sharedCount, 0);
  assert.equal(res2.sharedMats.size, 0);
});

test('uniqueSplitName prefers mesh name, falls back gracefully, and deduplicates', () => {
  const used = new Set(['Badge']);
  assert.equal(uniqueSplitName('Body', 'Mat', used), 'Body');
  assert.equal(uniqueSplitName('Body', 'Mat', used), 'Body 2');
  assert.equal(uniqueSplitName('', 'Mat', used), 'Mat');
  assert.equal(uniqueSplitName('', '', used), 'Object');
  assert.equal(uniqueSplitName('Badge', 'Mat', used), 'Badge 2');
});

test('patchGLB losslessly clones a shared material per mesh primitive while keeping BIN bytes untouched', () => {
  const bin = Buffer.from('0123456789abcdef'.repeat(4));
  const buf = makeGLB({
    asset: {version: '2.0'},
    buffers: [{byteLength: bin.length}],
    materials: [{name: 'SharedMat', pbrMetallicRoughness: {baseColorFactor: [1, 1, 1, 1], roughnessFactor: 0.7, metallicFactor: 0.1}}],
    meshes: [
      {name: 'Body', primitives: [{attributes: {}, material: 0}]},
      {name: 'Handle', primitives: [{attributes: {}, material: 0}]},
    ],
  }, bin);

  const out = patchGLB(buf, [
    {mesh: 0, primitive: 0, cloneFrom: 0, name: 'Body', color: [0.9, 0.1, 0.1], rough: 0.5, metal: 0},
    {mesh: 1, primitive: 0, cloneFrom: 0, name: 'Handle', color: [0.1, 0.2, 0.8], rough: 0.3, metal: 0.4},
  ]);

  const origParts = glbParts(buf);
  const patched = glbParts(out);
  assert.equal(sha(patched.bin), sha(origParts.bin), 'BIN chunk stays byte-for-byte identical');
  assert.equal(patched.json.materials.length, 3, 'two cloned materials appended');
  const mBody = patched.json.meshes[0].primitives[0].material;
  const mHandle = patched.json.meshes[1].primitives[0].material;
  assert.notEqual(mBody, mHandle, 'each mesh gets its own material index');
  assert.equal(patched.json.materials[mBody].name, 'Body');
  assert.deepEqual(patched.json.materials[mBody].pbrMetallicRoughness.baseColorFactor, [0.9, 0.1, 0.1, 1]);
  assert.equal(patched.json.materials[mHandle].name, 'Handle');
  assert.deepEqual(patched.json.materials[mHandle].pbrMetallicRoughness.baseColorFactor, [0.1, 0.2, 0.8, 1]);
  assert.equal(patched.json.materials[mHandle].pbrMetallicRoughness.metallicFactor, 0.4);
});

test('editor wires #splitObjRow checkbox, setSplitByObject, and _splitFrom export', () => {
  for (const id of ['splitObjRow', 'splitObj', 'splitObjText']) {
    assert.ok(editor.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(editor.includes('function setSplitByObject('));
  assert.ok(editor.includes('cloneFrom:m.userData._splitFrom'));
});
