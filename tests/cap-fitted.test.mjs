// node --test tests/cap-fitted.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const glbPath = new URL('../models/cap-fitted.glb', import.meta.url);
const file = readFileSync(glbPath);
const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
const jsonLen = dv.getUint32(12, true);
const gltf = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLen)));
const binOff = 20 + jsonLen + 8;
const bin = file.subarray(binOff);

test('cap-fitted.glb is a valid uncompressed glTF 2.0 binary (no Draco)', () => {
  assert.equal(dv.getUint32(0, true), 0x46546C67); // glTF
  assert.equal(dv.getUint32(4, true), 2);
  assert.equal(dv.getUint32(8, true), file.byteLength);
  assert.ok(!(gltf.extensionsUsed || []).includes('KHR_draco_mesh_compression'));
  assert.ok(!(gltf.extensionsRequired || []).includes('KHR_draco_mesh_compression'));
});

test('cap-fitted.glb has all expected materials and group/shade extras', () => {
  const byName = new Map(gltf.materials.map(m => [m.name, m]));
  const expected = [
    ['crown_panel_1', {group: 'crown'}],
    ['crown_panel_2', {group: 'crown'}],
    ['crown_panel_3', {group: 'crown'}],
    ['crown_panel_4', {group: 'crown'}],
    ['crown_panel_5', {group: 'crown'}],
    ['crown_panel_6', {group: 'crown'}],
    ['crown_stitching', {group: 'crown', shade: 0.82}],
    ['brim', {group: 'brim'}],
    ['brim_edge', {group: 'brim'}],
    ['brim_stitching', {group: 'brim', shade: 0.82}],
    ['underbrim', {group: 'underbrim'}],
    ['underbrim_stitching', {group: 'underbrim', shade: 0.82}],
    ['button', undefined],
    ['eyelets', undefined],
    ['crown_lining', undefined],
    ['sweatband', undefined],
  ];
  assert.equal(gltf.materials.length, expected.length);
  for (const [name, extras] of expected) {
    const mat = byName.get(name);
    assert.ok(mat, `missing material ${name}`);
    assert.deepEqual(mat.extras, extras, `extras mismatch on ${name}`);
  }
});

test('every primitive in cap-fitted.glb has TEXCOORD_0 and unit-length finite normals', () => {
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

test('cap-fitted.glb matches authentic 59FIFTY high-crown and flat-brim proportions', () => {
  const bounds = name => {
    const mesh = gltf.meshes.find(m => m.name === name);
    assert.ok(mesh, `missing mesh ${name}`);
    const acc = gltf.accessors[mesh.primitives[0].attributes.POSITION];
    return {min: acc.min, max: acc.max};
  };
  let crownMinX = Infinity, crownMaxX = -Infinity, crownMinY = Infinity, crownMaxY = -Infinity;
  for (let i = 1; i <= 6; i++) {
    const b = bounds(`crown_panel_${i}`);
    crownMinX = Math.min(crownMinX, b.min[0]);
    crownMaxX = Math.max(crownMaxX, b.max[0]);
    crownMinY = Math.min(crownMinY, b.min[1]);
    crownMaxY = Math.max(crownMaxY, b.max[1]);
  }
  const crownW = crownMaxX - crownMinX;
  const crownH = crownMaxY - crownMinY;
  const hwRatio = crownH / crownW;
  assert.ok(hwRatio >= 0.74 && hwRatio <= 0.86, `expected authentic high-crown H/W ratio in [0.74, 0.86], got ${hwRatio.toFixed(3)}`);

  const brim = bounds('brim');
  const under = bounds('underbrim');
  // Underbrim sits flush with the crown base hem (no awkward sag below the crown)
  assert.ok(under.min[1] >= crownMinY - 0.015, `underbrim minY (${under.min[1]}) should sit flush with crown minY (${crownMinY})`);
  // Flat visor top stays nearly level across its length
  assert.ok(brim.max[1] - brim.min[1] < 0.035, `flat brim top vertical spread should stay tight, got ${(brim.max[1] - brim.min[1]).toFixed(4)}`);
});

