// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure "original GLB bytes" block of src/editor.html in Node: texture bytes must come out of the file untouched.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root = new URL('../', import.meta.url);
const editor = readFileSync(new URL('src/editor.html', root), 'utf8');
const code = editor.match(/\/\/ <glb-bytes>[^\n]*\n([\s\S]*?)\/\/ <\/glb-bytes>/)[1];
const {glbParts, glbTextureURL, glbColorTexture, patchGLB} = new Function(code + '\nreturn {glbParts, glbTextureURL, glbColorTexture, patchGLB};')();

const sha = b => createHash('sha256').update(b).digest('hex');
const pad = (u, fill) => { const n = (4 - u.length % 4) % 4; return Buffer.concat([u, Buffer.alloc(n, fill)]); };
function makeGLB(json, bin) {
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20), b = bin && pad(Buffer.from(bin), 0);
  const total = 12 + 8 + j.length + (b ? 8 + b.length : 0), out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546C67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4E4F534A, 16); j.copy(out, 20);
  if (b) { const o = 20 + j.length; out.writeUInt32LE(b.length, o); out.writeUInt32LE(0x004E4942, o + 4); b.copy(out, o + 8); }
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}
const png = Buffer.from('89504e470d0a1a0a' + 'ab'.repeat(3001), 'hex'); // 3009 "image" bytes, not a real PNG: only bytes matter here

test('texture bytes come out of the BIN chunk exactly as stored (no re-encode, no resize)', () => {
  const bin = Buffer.concat([Buffer.alloc(16, 7), png]);
  const buf = makeGLB({asset: {version: '2.0'}, buffers: [{byteLength: bin.length}],
    bufferViews: [{buffer: 0, byteOffset: 16, byteLength: png.length}],
    images: [{bufferView: 0, mimeType: 'image/png'}], textures: [{source: 0}]}, bin);
  const parts = glbParts(buf);
  const url = glbTextureURL(parts, 0);
  assert.match(url, /^data:image\/png;base64,/);
  assert.equal(sha(Buffer.from(url.split(',')[1], 'base64')), sha(png));
});

test('data: URI images are returned as is; external or missing images give null', () => {
  const buf = makeGLB({asset: {version: '2.0'}, images: [{uri: 'data:image/jpeg;base64,QUJD'}, {uri: 'tex.png'}, {bufferView: 0, mimeType: 'image/png'}],
    textures: [{source: 0}, {source: 1}, {source: 2}]});
  const parts = glbParts(buf);
  assert.equal(glbTextureURL(parts, 0), 'data:image/jpeg;base64,QUJD');
  assert.equal(glbTextureURL(parts, 1), null);
  assert.equal(glbTextureURL(parts, 2), null);
  assert.equal(glbTextureURL(parts, 5), null);
});

test('a material with texCoord > 0 (the cap) still finds its texture through the material', () => {
  const file = readFileSync(new URL('models/cap-strapback.glb', root)), buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const parts = glbParts(buf), i = parts.json.materials.findIndex(m => m.pbrMetallicRoughness?.baseColorTexture?.texCoord > 0);
  assert.ok(i >= 0);
  assert.equal(glbColorTexture(parts, i), 0);
  assert.equal(glbColorTexture(parts, 9999), undefined);
  assert.match(glbTextureURL(parts, glbColorTexture(parts, i)), /^data:image\/jpeg;base64,/);
});

test('non-GLB input is rejected', () => {
  assert.equal(glbParts(new ArrayBuffer(8)), null);
  assert.equal(glbParts(new TextEncoder().encode('{"asset":{"version":"2.0"}}   ').buffer), null);
});

test('the cap model: its 2048px texture is read back byte for byte', () => {
  const file = readFileSync(new URL('models/cap-strapback.glb', root));
  const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const parts = glbParts(buf);
  const im = parts.json.images[parts.json.textures[0].source], bv = parts.json.bufferViews[im.bufferView];
  const orig = file.subarray(20 + parts.jsonLen + 8 + (bv.byteOffset || 0), 20 + parts.jsonLen + 8 + (bv.byteOffset || 0) + bv.byteLength);
  const url = glbTextureURL(parts, 0);
  assert.equal(sha(Buffer.from(url.split(',')[1], 'base64')), sha(orig));
  assert.ok(bv.byteLength > 1_000_000, 'full-size texture, not a 1024px copy');
});

test('editor no longer caps texture size at 1024px', () => {
  assert.ok(!/1024\s*\//.test(editor), 'no Math.min(1, 1024 / …) downscale left');
  assert.ok(!/uploadTex[\s\S]{0,900}\.drawImage\(img, 0, 0, c\.width, c\.height\)/.test(editor));
});

// ---- export keeps the original bytes ----
const capFile = readFileSync(new URL('models/cap-strapback.glb', root));
const capBuf = capFile.buffer.slice(capFile.byteOffset, capFile.byteOffset + capFile.length);
const capParts = glbParts(capBuf);
const capEdit = (o = {}) => ({material: 0, name: capParts.json.materials[0].name, color: capParts.json.materials[0].pbrMetallicRoughness?.baseColorFactor?.slice(0, 3) || [1, 1, 1], ...o});
const tail = (b, parts) => Buffer.from(b, 20 + parts.jsonLen); // everything after the JSON chunk: BIN with Draco geometry + images

test('export with no edits returns the very same bytes', () => {
  assert.equal(patchGLB(capBuf, [capEdit()]), capBuf);
  assert.equal(patchGLB(capBuf, []), capBuf);
});

test('colour/roughness/metal edit: only the JSON chunk changes, Draco geometry and texture bytes are untouched', () => {
  const out = patchGLB(capBuf, [capEdit({color: [0.8, 0.1, 0.1], rough: 0.25, metal: 0.5, name: 'Renamed'})]);
  assert.notEqual(out, capBuf);
  const p = glbParts(out), m = p.json.materials[0];
  assert.deepEqual(m.pbrMetallicRoughness.baseColorFactor.slice(0, 3), [0.8, 0.1, 0.1]);
  assert.equal(m.pbrMetallicRoughness.roughnessFactor, 0.25);
  assert.equal(m.pbrMetallicRoughness.metallicFactor, 0.5);
  assert.equal(m.name, 'Renamed');
  assert.deepEqual(p.json.extensionsUsed, capParts.json.extensionsUsed, 'extensions (Draco, if any) kept');
  assert.equal(sha(Buffer.from(tail(out, p))), sha(Buffer.from(tail(capBuf, capParts))), 'BIN chunk byte-identical');
  assert.equal(new DataView(out).getUint32(8, true), out.byteLength, 'header length matches');
  assert.equal(p.json.images.length, capParts.json.images.length);
  assert.ok(out.byteLength - capBuf.byteLength < 2000, 'only a few bytes of JSON added');
  assert.deepEqual(p.json.meshes, capParts.json.meshes);
});

test('a texture that is already in the file is reused, a new one is embedded untouched', () => {
  const j = capParts.json, own = glbTextureURL(capParts, 0);
  const mi = j.materials.findIndex(m => m.pbrMetallicRoughness?.baseColorTexture);
  const base = {material: mi, name: j.materials[mi].name, color: j.materials[mi].pbrMetallicRoughness.baseColorFactor?.slice(0, 3) || [1, 1, 1]};
  const same = patchGLB(capBuf, [{...base, tex: own}]);
  assert.equal(same, capBuf, 'same image as the original texture: nothing to change');
  const url = 'data:image/png;base64,' + png.toString('base64');
  const out = patchGLB(capBuf, [{...base, tex: url, repeat: 2}]), p = glbParts(out);
  const info = p.json.materials[mi].pbrMetallicRoughness.baseColorTexture;
  const img = p.json.images[p.json.textures[info.index].source];
  assert.equal(img.uri, undefined, 'added texture stored as binary bufferView, not base64 data URI');
  assert.equal(img.mimeType, 'image/png');
  assert.equal(typeof img.bufferView, 'number');
  assert.equal(glbTextureURL(p, info.index), url, 'round-trips exact PNG bytes untouched');
  assert.deepEqual(info.extensions.KHR_texture_transform.scale, [2, 2]);
  assert.ok(p.json.extensionsUsed.includes('KHR_texture_transform'));
  assert.equal(sha(Buffer.from(p.bin.subarray(0, capParts.bin.byteLength))), sha(Buffer.from(capParts.bin)), 'original BIN prefix byte-identical');
  const gone = glbParts(patchGLB(capBuf, [{...base, tex: null}]));
  assert.equal(gone.json.materials[mi].pbrMetallicRoughness.baseColorTexture, undefined);
});

test('editor export uses the original bytes for .glb models; viewer embeds and downloads them without re-encoding', () => {
  assert.match(editor, /const exportGLB = \(\) => srcGLB\?\.root === root \? glbDecals\(\)\.then\(ds => patchGLB\(srcGLB\.buf, glbEdits\(\), ds\)\)/);
  const viewer = readFileSync(new URL('src/viewer.html', root), 'utf8');
  assert.ok(!viewer.includes('GLTFExporter'), 'viewer download no longer re-exports');
  assert.match(viewer, /import \{DRACOLoader\}/);
  assert.match(viewer, /setDRACOLoader\(dracoLoader\)/);
  assert.match(viewer, /new Blob\(\[patchGLB\(bytes\.buffer, viewerEdits\(\)\)\], \{type:'model\/gltf-binary'\}\)/);
});

test('a replacement texture keeps the UV set (texCoord) of the texture it replaces', () => {
  const j = capParts.json, mi = j.materials.findIndex(m => m.pbrMetallicRoughness?.baseColorTexture?.texCoord > 0);
  assert.ok(mi >= 0, 'cap has a material on its second UV set');
  const url = 'data:image/png;base64,' + png.toString('base64');
  const out = patchGLB(capBuf, [{material: mi, color: [1, 1, 1], tex: url}]), info = glbParts(out).json.materials[mi].pbrMetallicRoughness.baseColorTexture;
  assert.notEqual(info.index, j.materials[mi].pbrMetallicRoughness.baseColorTexture.index);
  assert.equal(info.texCoord, j.materials[mi].pbrMetallicRoughness.baseColorTexture.texCoord);
});

test('the viewer has the same original-bytes code as the editor, and its download patches only the picked looks', () => {
  const viewer = readFileSync(new URL('src/viewer.html', root), 'utf8');
  const block = s => s.match(/\/\/ <glb-bytes>[^\n]*\n([\s\S]*?)\/\/ <\/glb-bytes>/)[1];
  assert.equal(block(viewer), block(editor));
  assert.match(viewer, /patchGLB\(bytes\.buffer, viewerEdits\(\)\)/);
  assert.match(viewer, /m\.userData\.picked = true/);
  assert.ok(!viewer.includes('GLTFExporter'));
  const edits = viewer.match(/\nfunction viewerEdits\(\)\{[\s\S]*?\n\}/)[0];
  const parts = glbParts(capBuf), mats = parts.json.materials;
  const three = i => ({isMesh: true, material: {userData: {}, name: mats[i].name, color: {r: 1, g: 1, b: 1}, roughness: 0.85, metalness: 0, map: null, userData: {}}});
  const run = list => new Function('bytes', 'glbParts', 'root', `${edits}\nreturn viewerEdits();`)({buffer: capBuf}, glbParts, {traverse: f => list.forEach(f)});
  assert.deepEqual(run([three(0), three(1)]), [], 'nothing picked: no edits');
  const picked = three(1); picked.material.userData.picked = true; picked.material.color = {r: 0.2, g: 0.3, b: 0.4};
  const e = run([three(0), picked]);
  assert.equal(e.length, 1); assert.equal(e[0].material, 1); assert.deepEqual(e[0].color, [0.2, 0.3, 0.4]); assert.equal(e[0].tex, null);
  const out = patchGLB(capBuf, []); assert.equal(out, capBuf, 'default look: the embedded bytes themselves');
});

test('patchGLB embeds logo & patch decals after the untouched original BIN chunk and keeps them on viewer download', () => {
  const realLogo = readFileSync(new URL('assets/logos/mlb/los-angeles-dodgers/primary-2012-present.png', root));
  const decal = {
    slot: 'front',
    name: 'Front logo',
    pos: new Float32Array([-0.1, 0.4, 0.3,  0.1, 0.4, 0.3,  0.0, 0.6, 0.28]),
    norm: new Float32Array([0, 0, 1,  0, 0, 1,  0, 0, 1]),
    uv: new Float32Array([0, 1,  1, 1,  0.5, 0]),
    img: new Uint8Array(realLogo),
    mime: 'image/png',
    extras: {studioDecal: 'front', logoId: 42, scale: 1.2, pos: {x: 0.1, y: -0.2}},
  };
  const out = patchGLB(capBuf, [capEdit({color: [0.1, 0.2, 0.4]})], [decal]);
  const p = glbParts(out);
  assert.equal(new DataView(out).getUint32(8, true), out.byteLength, 'GLB total byteLength header matches');
  assert.equal(p.bin.byteLength % 4, 0, 'BIN chunk is 4-byte aligned');
  // Original cap BIN prefix (every original geometry & 2048px cap texture byte) is untouched byte-for-byte
  assert.equal(sha(p.bin.subarray(0, capParts.bin.byteLength)), sha(capParts.bin), 'original BIN bytes untouched');
  // Real Dodgers logo image bytes inside the exported GLB are byte-for-byte identical to the original PNG file
  const decalTexIdx = p.json.textures.length - 1;
  const extractedLogo = Buffer.from(glbTextureURL(p, decalTexIdx).split(',')[1], 'base64');
  assert.equal(sha(extractedLogo), sha(realLogo), 'embedded logo PNG is byte-for-byte identical');
  // Scene has the decal node with studioDecal extras and valid POSITION min/max
  const scNodes = p.json.scenes[p.json.scene ?? 0].nodes;
  const dNode = p.json.nodes[scNodes[scNodes.length - 1]];
  assert.equal(dNode.extras.studioDecal, 'front');
  const posAcc = p.json.accessors[p.json.meshes[dNode.mesh].primitives[0].attributes.POSITION];
  assert.equal(posAcc.count, 3);
  assert.ok(Math.abs(posAcc.min[0] - (-0.1)) < 1e-6 && Math.abs(posAcc.max[1] - 0.6) < 1e-6);

  // Visitor download in viewer.html (decals === undefined) keeps the embedded decal while patching picked material
  const dl = patchGLB(out, [capEdit({color: [0.6, 0.1, 0.1]})]);
  const dlParts = glbParts(dl);
  assert.ok(dlParts.json.scenes[0].nodes.some(ni => dlParts.json.nodes[ni].extras?.studioDecal === 'front'), 'viewer download keeps decal');
  assert.deepEqual(dlParts.json.materials[0].pbrMetallicRoughness.baseColorFactor.slice(0, 3), [0.6, 0.1, 0.1]);

  // Re-exporting from editor with decals = [] removes old studioDecal scene nodes cleanly
  const cleared = glbParts(patchGLB(out, [], []));
  assert.ok(!cleared.json.scenes[0].nodes.some(ni => cleared.json.nodes[ni].extras?.studioDecal), 'removed decal detached from scene');
});

test('lossless RGBA PNG encoder keeps exact unpremultiplied RGB bytes even at low alpha', async () => {
  const pngCode = editor.match(/\/\/ <lossless-png>[^\n]*\n([\s\S]*?)\/\/ <\/lossless-png>/)[1];
  const {encodePNG} = new Function(pngCode + '\nreturn {encodePNG};')();
  const {inflateSync} = await import('node:zlib');
  const rgba = new Uint8Array([200, 17, 43, 16,  12, 34, 56, 255,  99, 88, 77, 0,  255, 250, 245, 1]);
  const bytes = await encodePNG(rgba, 2, 2);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  // Find IDAT chunk and verify decompressed scanlines match rgba bit-for-bit
  let off = 8, idat = null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (off < bytes.length) {
    const len = dv.getUint32(off), tp = String.fromCharCode(...bytes.subarray(off + 4, off + 8));
    if (tp === 'IDAT') idat = bytes.subarray(off + 8, off + 8 + len);
    off += 12 + len;
  }
  const raw = inflateSync(idat);
  assert.deepEqual([...raw], [0, 200, 17, 43, 16, 12, 34, 56, 255,  0, 99, 88, 77, 0, 255, 250, 245, 1]);
});
