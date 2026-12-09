// node --test tests/*.test.mjs   (no dependencies)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const run = readFileSync(new URL('../tools/cap-repair/run.sh', import.meta.url), 'utf8');

test('cap-repair does not re-compress the model in its last step', () => {
  const steps = run.split('\n').filter(l => l.trim() && !l.startsWith('#'));
  assert.ok(!steps.some(l => /\bencode\b|draco/i.test(l.replace(/#.*$/, ''))), 'no Draco encode step');
  assert.match(steps.at(-2), /^cp \$W\/10\.glb \.\.\/\.\.\/models\/cap-strapback\.glb\b/);
  execFileSync('bash', ['-n', new URL('../tools/cap-repair/run.sh', import.meta.url).pathname]);
});

test('cap-repair normalises normals before the final copy', () => {
  const steps = run.split('\n').filter(l => l.trim() && !l.startsWith('#'));
  assert.match(steps.at(-3), /^node normals\.mjs\s+\$W\/09\.glb \$W\/10\.glb\b/);
});

test('the committed cap model has only unit-length, non-zero normals', () => {
  const b = readFileSync(new URL('../models/cap-strapback.glb', import.meta.url));
  const jsonLen = b.readUInt32LE(12), J = JSON.parse(b.subarray(20, 20 + jsonLen).toString());
  let bin = -1; for (let o = 20 + jsonLen; o + 8 <= b.length;) { const n = b.readUInt32LE(o); if (b.readUInt32LE(o + 4) === 0x004E4942) { bin = o + 8; break; } o += 8 + n; }
  let checked = 0, bad = 0;
  for (const mesh of J.meshes) for (const p of mesh.primitives) {
    const a = J.accessors[p.attributes.NORMAL], bv = J.bufferViews[a.bufferView];
    const off = bin + (bv.byteOffset || 0) + (a.byteOffset || 0), st = bv.byteStride || 12;
    for (let i = 0; i < a.count; i++) {
      const l = Math.hypot(b.readFloatLE(off + i * st), b.readFloatLE(off + i * st + 4), b.readFloatLE(off + i * st + 8));
      checked++; if (!(Math.abs(l - 1) <= 1e-4)) bad++;
    }
  }
  assert.ok(checked > 0);
  assert.equal(bad, 0, `${bad} of ${checked} normals are not unit length`);
});
