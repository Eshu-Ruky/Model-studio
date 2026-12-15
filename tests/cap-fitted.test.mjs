// node --test tests/cap-fitted.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const glbPath = new URL('../models/59fifty/cap-fitted.glb', import.meta.url);
const file = readFileSync(glbPath);
const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
const jsonLen = dv.getUint32(12, true);
const gltf = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLen)));
const binOff = 20 + jsonLen + 8;
const bin = file.subarray(binOff);

test('models/59fifty/cap-fitted.glb is a valid uncompressed glTF 2.0 binary (no Draco)', () => {
  assert.equal(dv.getUint32(0, true), 0x46546C67); // glTF
  assert.equal(dv.getUint32(4, true), 2);
  assert.equal(dv.getUint32(8, true), file.byteLength);
  assert.ok(!(gltf.extensionsUsed || []).includes('KHR_draco_mesh_compression'));
  assert.ok(!(gltf.extensionsRequired || []).includes('KHR_draco_mesh_compression'));
});

test('models/59fifty/cap-fitted.glb has split colorable parts with PBR textures and group extras', () => {
  const byName = new Map(gltf.materials.map(m => [m.name, m]));
  const expected = [
    ['crown_panel_1', {group: 'crown'}],
    ['crown_panel_2', {group: 'crown'}],
    ['crown_panel_3', {group: 'crown'}],
    ['crown_panel_4', {group: 'crown'}],
    ['crown_panel_5', {group: 'crown'}],
    ['crown_panel_6', {group: 'crown'}],
    ['brim', {group: 'brim'}],
    ['underbrim', {group: 'underbrim'}],
    ['button', undefined],
    ['eyelets', undefined],
    ['crown_lining', undefined],
  ];
  assert.equal(gltf.materials.length, expected.length);
  for (const [name, extras] of expected) {
    const mat = byName.get(name);
    assert.ok(mat, `missing material ${name}`);
    assert.deepEqual(mat.extras, extras, `extras mismatch on ${name}`);
    assert.ok(mat.pbrMetallicRoughness?.baseColorTexture, `${name} missing baseColorTexture`);
    assert.ok(mat.pbrMetallicRoughness?.metallicRoughnessTexture, `${name} missing metallicRoughnessTexture`);
    assert.ok(mat.normalTexture, `${name} missing normalTexture`);
  }
  assert.ok(Array.isArray(gltf.images) && gltf.images.length >= 3, 'expected embedded PBR images');
});

test('every primitive in models/59fifty/cap-fitted.glb has TEXCOORD_0 and unit-length finite normals', () => {
  for (const mesh of gltf.meshes) {
    for (const prim of mesh.primitives) {
      assert.notEqual(prim.attributes.POSITION, undefined, `${mesh.name} missing POSITION`);
      assert.notEqual(prim.attributes.NORMAL, undefined, `${mesh.name} missing NORMAL`);
      assert.notEqual(prim.attributes.TEXCOORD_0, undefined, `${mesh.name} missing TEXCOORD_0`);

      const acc = gltf.accessors[prim.attributes.NORMAL];
      const bv = gltf.bufferViews[acc.bufferView];
      const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const normals = new Float32Array(bin.buffer, bin.byteOffset + off, acc.count * 3);
      for (let i = 0; i < acc.count; i++) {
        const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
        const l = Math.hypot(nx, ny, nz);
        assert.ok(Number.isFinite(l) && Math.abs(l - 1) < 1e-4, `${mesh.name} normal #${i} len=${l}`);
      }
    }
  }
});

test('models/59fifty/cap-fitted.glb has authentic 59FIFTY overall proportions', () => {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of gltf.meshes) {
    const acc = gltf.accessors[mesh.primitives[0].attributes.POSITION];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], acc.min[i]);
      max[i] = Math.max(max[i], acc.max[i]);
    }
  }
  const width = max[0] - min[0];
  const height = max[1] - min[1];
  const depth = max[2] - min[2];
  assert.ok(width > 0 && height > 0 && depth > 0, 'non-degenerate bounding box');
  const hwRatio = height / width;
  const dwRatio = depth / width;
  assert.ok(hwRatio >= 0.55 && hwRatio <= 0.9, `expected 59FIFTY H/W ratio in [0.55, 0.90], got ${hwRatio.toFixed(3)}`);
  assert.ok(dwRatio >= 1.25 && dwRatio <= 1.8, `expected 59FIFTY D/W ratio in [1.25, 1.80], got ${dwRatio.toFixed(3)}`);
});

