// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure <logo-place> block of src/editor.html in Node: default side-patch position, sizing, and moving.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const code = editor.match(/\/\/ <logo-place>[^\n]*\n([\s\S]*?)\/\/ <\/logo-place>/)[1];
const {SLOT, clampSlot, slotPose, pointToSlotOffset, decalBoxSize} =
  new Function(code + '\nreturn {SLOT, clampSlot, slotPose, pointToSlotOffset, decalBoxSize};')();

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `expected ${a} ≈ ${b}`);

test('default front sits centred over the brim; default side sits centred on the viewer-left panel under the eyelet', () => {
  const fwd = {x: 0, y: 0, z: 1};
  const front = slotPose('front', fwd, 0.2, 0.8);
  near(front.dir.x, 0);
  near(front.dir.z, 1);
  near(front.y0, 0.2 + 0.8 * SLOT.front.h);

  const side = slotPose('side', fwd, 0.2, 0.8);
  // viewer's left facing the cap (fwd = +Z) is -X (forward × up)
  assert.ok(side.dir.x < -0.98, `expected side patch centred on viewer-left panel (-X), got x=${side.dir.x}`);
  // centred between the -56.5° front seam and -119° rear-side seam (~ -88°, z near 0)
  assert.ok(Math.abs(side.dir.z) < 0.1, `expected side patch centred on panel, got z=${side.dir.z}`);
  assert.ok(side.y0 < front.y0, 'side patch sits lower toward the bottom hem than the front logo');
});

test('horizontal offset moves right on screen when facing either slot, and height offset moves up/down with clamping', () => {
  const fwd = {x: 0, y: 0, z: 1};
  // Facing front (+Z -> 0): screen-right is +X
  assert.ok(slotPose('front', fwd, 0, 1, {x: 0.5, y: 0}).dir.x > 0);
  assert.ok(slotPose('front', fwd, 0, 1, {x: -0.5, y: 0}).dir.x < 0);

  // Facing left side (-X -> 0): screen-right is +Z (toward the front brim), screen-left is -Z (toward the back)
  const s0 = slotPose('side', fwd, 0, 1, {x: 0, y: 0});
  const sRight = slotPose('side', fwd, 0, 1, {x: 0.4, y: 0});
  const sLeft = slotPose('side', fwd, 0, 1, {x: -0.6, y: 0});
  assert.ok(sRight.dir.z > s0.dir.z, 'moving right on side shifts further toward the front seam');
  assert.ok(sLeft.dir.z < s0.dir.z, 'moving left on side shifts toward the back of the cap');

  // Vertical movement & clamping beyond [-1, 1]
  const hi = slotPose('front', fwd, 0.1, 0.8, {x: 0, y: 1});
  const clamped = slotPose('front', fwd, 0.1, 0.8, {x: 0, y: 9});
  assert.ok(hi.y0 > slotPose('front', fwd, 0.1, 0.8).y0);
  near(hi.y0, clamped.y0);
  assert.equal(clampSlot(NaN), 0);
});

test('pointToSlotOffset inverts slotPose across rotated cap orientations for 3D drag tracking', () => {
  // arbitrary horizontal forward vector (not axis-aligned)
  const fwd = {x: Math.cos(1.1), y: 0, z: Math.sin(1.1)}, center = {x: -0.15, y: 0.6, z: 0.25};
  for (const slot of ['front', 'side']) {
    for (const off of [{x: 0, y: 0}, {x: -0.65, y: 0.4}, {x: 0.8, y: -0.75}]) {
      const pose = slotPose(slot, fwd, 0.18, 0.82, off);
      const R = 0.62;
      const pt = {x: center.x + pose.dir.x * R, y: pose.y0, z: center.z + pose.dir.z * R};
      const got = pointToSlotOffset(slot, pt, center, fwd, 0.18, 0.82);
      near(got.x, off.x, 1e-6);
      near(got.y, off.y, 1e-6);
    }
  }
});

test('decalBoxSize scales width and height proportionally with the size slider and keeps safe projection depth', () => {
  const capSize = {x: 1.3, y: 0.82, z: 1.46};
  for (const [slot, aspect] of [['front', 1.6], ['side', 0.9]]) {
    const base = decalBoxSize(slot, capSize, aspect, 1);
    const small = decalBoxSize(slot, capSize, aspect, 0.5);
    const big = decalBoxSize(slot, capSize, aspect, 1.5);
    near(base.w / base.h, aspect);
    near(small.w, base.w * 0.5);
    near(small.h, base.h * 0.5);
    near(big.w, base.w * 1.5);
    near(big.h, base.h * 1.5);
    assert.ok(small.d >= capSize.x * 0.25 - 1e-6, 'small decal keeps enough depth for curved panels');
    assert.ok(big.d <= capSize.x * 0.6 + 1e-6, 'large decal never reaches opposite side of crown');
  }
});

test('back slot sits centred on the rear panel, inverts 3D drag tracking, and scales safely', () => {
  const fwd = {x: 0, y: 0, z: 1};
  const back = slotPose('back', fwd, 0.2, 0.8);
  near(back.dir.x, 0);
  near(back.dir.z, -1);
  near(back.y0, 0.2 + 0.8 * SLOT.back.h);

  const center = {x: 0, y: 0.5, z: 0}, off = {x: 0.4, y: -0.25};
  const pose = slotPose('back', fwd, 0.2, 0.8, off);
  const pt = {x: pose.dir.x * 0.6, y: pose.y0, z: pose.dir.z * 0.6};
  const inv = pointToSlotOffset('back', pt, center, fwd, 0.2, 0.8);
  near(inv.x, off.x, 1e-6);
  near(inv.y, off.y, 1e-6);

  const sz = decalBoxSize('back', {x: 1.3, y: 0.82, z: 1.46}, 1.4, 1);
  near(sz.w / sz.h, 1.4);
  assert.ok(editor.includes('data-slot="back"') && editor.includes('id="lbTabBack"'));
});

test('editor wires scale[slot] into decal sizing and renders size, position and reset controls', () => {
  assert.match(editor, /decalBoxSize\(slot,\s*cap\.size,\s*t\.aspect,\s*scale\[slot\]\)/);
  for (const attr of ['data-size', 'data-x', 'data-y', 'data-reset']) assert.ok(editor.includes(attr), attr);
});
