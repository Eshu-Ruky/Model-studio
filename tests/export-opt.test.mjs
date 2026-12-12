// node --test tests/*.test.mjs   (no dependencies)
// Verifies zero-quality-cost export optimization:
// 1. patchGLB stores added/picked textures as raw binary bufferViews (never base64 data URIs in GLB JSON).
// 2. packViewerTextures / unpackViewerTextures deduplicate option textures and reuse textures already in D.glb.
// 3. Round-tripping preserves every single image byte identically (zero quality loss) and stays backwards-compatible.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root = new URL('../', import.meta.url);
const editor = readFileSync(new URL('src/editor.html', root), 'utf8');
const viewer = readFileSync(new URL('src/viewer.html', root), 'utf8');
const code = editor.match(/\/\/ <glb-bytes>[^\n]*\n([\s\S]*?)\/\/ <\/glb-bytes>/)[1];
const {b64, glbParts, glbTextureURL, patchGLB, packViewerTextures, unpackViewerTextures} =
  new Function(code + '\nreturn {b64, glbParts, glbTextureURL, patchGLB, packViewerTextures, unpackViewerTextures};')();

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

const bigPng = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(48000, 0x5a)]);
const bigUrl = 'data:image/png;base64,' + bigPng.toString('base64');
const altJpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(24000, 0x3c)]);
const altUrl = 'data:image/jpeg;base64,' + altJpg.toString('base64');

test('patchGLB stores picked/uploaded textures as binary bufferViews without double-base64 bloat', () => {
  const origBin = Buffer.alloc(64, 0x11);
  const baseBuf = makeGLB({
    asset: {version: '2.0'},
    buffers: [{byteLength: origBin.length}],
    materials: [{name: 'Body', pbrMetallicRoughness: {baseColorFactor: [1, 1, 1, 1]}}],
  }, origBin);

  const out = patchGLB(baseBuf, [{material: 0, color: [1, 1, 1], tex: bigUrl}]);
  const p = glbParts(out);
  const im = p.json.images[0];
  assert.equal(im.uri, undefined, 'no data URI in GLB JSON');
  assert.equal(im.mimeType, 'image/png');
  assert.equal(typeof im.bufferView, 'number');
  // Size overhead over raw binary bytes should be tiny (only JSON + 4-byte alignment), NOT +33% base64
  assert.ok(out.byteLength < origBin.length + bigPng.length + 1024, 'stored as raw binary, not base64');
  // Original BIN prefix untouched and exact PNG bytes preserved
  assert.equal(sha(Buffer.from(p.bin.subarray(0, origBin.length))), sha(origBin));
  const recovered = glbTextureURL(p, 0);
  assert.equal(sha(Buffer.from(recovered.split(',')[1], 'base64')), sha(bigPng));
});

test('packViewerTextures avoids storing GLB-embedded textures twice and deduplicates shared option textures', () => {
  const origBin = Buffer.alloc(32, 0x22);
  const baseBuf = makeGLB({
    asset: {version: '2.0'},
    buffers: [{byteLength: origBin.length}],
    materials: [{name: 'Crown', pbrMetallicRoughness: {baseColorFactor: [1, 1, 1, 1]}}, {name: 'Brim', pbrMetallicRoughness: {baseColorFactor: [1, 1, 1, 1]}}],
  }, origBin);
  // Apply bigUrl onto Crown in the GLB
  const exportedGlb = patchGLB(baseBuf, [{material: 0, color: [1, 1, 1], tex: bigUrl}]);

  const rawParts = [
    {mat: 'Crown', mats: ['Crown'], label: 'Crown', options: [
      {name: 'Uploaded', color: '#ffffff', rough: 0.8, metal: 0, tex: bigUrl, repeat: 1},
      {name: 'Alt', color: '#ffffff', rough: 0.8, metal: 0, tex: altUrl, repeat: 1},
    ]},
    {mat: 'Brim', mats: ['Brim'], label: 'Brim', options: [
      {name: 'Same Uploaded', color: '#ffffff', rough: 0.8, metal: 0, tex: bigUrl, repeat: 2},
      {name: 'Same Alt', color: '#ffffff', rough: 0.8, metal: 0, tex: altUrl, repeat: 1},
    ]},
  ];

  const packed = packViewerTextures(rawParts, exportedGlb);
  // bigUrl is already in exportedGlb (texture 0), so both parts reference 'glb:0' and it is NOT in packed.textures
  assert.equal(packed.parts[0].options[0].tex, 'glb:0');
  assert.equal(packed.parts[1].options[0].tex, 'glb:0');
  // altUrl is NOT in exportedGlb, so it is stored ONCE in packed.textures[0] and both parts reference 'tex:0'
  assert.equal(packed.textures.length, 1);
  assert.equal(packed.textures[0], altUrl);
  assert.equal(packed.parts[0].options[1].tex, 'tex:0');
  assert.equal(packed.parts[1].options[1].tex, 'tex:0');

  // Serialized viewer payload must be drastically smaller than the naive unoptimized JSON
  const naiveJson = JSON.stringify({parts: rawParts, glb: b64(exportedGlb)});
  const packedJson = JSON.stringify({parts: packed.parts, textures: packed.textures, glb: b64(exportedGlb)});
  assert.ok(packedJson.length < naiveJson.length - bigUrl.length * 1.8, 'eliminates duplicate base64 texture payloads');

  // Unpacking restores every single byte identically
  const unpacked = unpackViewerTextures(packed.parts, packed.textures, glbParts(exportedGlb));
  assert.equal(unpacked[0].options[0].tex, bigUrl);
  assert.equal(unpacked[1].options[0].tex, bigUrl);
  assert.equal(unpacked[0].options[1].tex, altUrl);
  assert.equal(unpacked[1].options[1].tex, altUrl);
});

test('unpackViewerTextures remains backwards-compatible with legacy data: URL options', () => {
  const legacy = [{mat: 'Base', mats: ['Base'], label: 'Base', options: [{name: 'Legacy', color: '#ffffff', tex: altUrl}]}];
  const unpacked = unpackViewerTextures(legacy, undefined, null);
  assert.equal(unpacked[0].options[0].tex, altUrl);
});

test('editor and viewer wire packViewerTextures and unpackViewerTextures', () => {
  assert.ok(editor.includes('packViewerTextures(rawParts, glbBuf)'), 'editor packs viewer textures on export');
  assert.ok(editor.includes('unpackViewerTextures(D.parts, D.textures, glbParts(bytes.buffer))'), 'editor unpacks on viewer re-import');
  assert.ok(viewer.includes('unpackViewerTextures(D.parts, D.textures, glbParts(bytes.buffer))'), 'viewer unpacks on load');
});
