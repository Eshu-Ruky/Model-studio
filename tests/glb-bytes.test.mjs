// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure "original GLB bytes" block of src/editor.html in Node: texture bytes must come out of the file untouched.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root = new URL('../', import.meta.url);
const editor = readFileSync(new URL('src/editor.html', root), 'utf8');
const code = editor.match(/\/\/ <glb-bytes>[^\n]*\n([\s\S]*?)\/\/ <\/glb-bytes>/)[1];
const {glbParts, glbTextureURL} = new Function(code + '\nreturn {glbParts, glbTextureURL};')();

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

test('non-GLB input is rejected', () => {
  assert.equal(glbParts(new ArrayBuffer(8)), null);
  assert.equal(glbParts(new TextEncoder().encode('{"asset":{"version":"2.0"}}   ').buffer), null);
});

test('the cap model: its 2048px texture is read back byte for byte', () => {
  const file = readFileSync(new URL('models/cap-strapback.glb', root));
  const buf = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const parts = glbParts(buf);
  assert.ok(parts.json.extensionsUsed.includes('KHR_draco_mesh_compression'));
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
