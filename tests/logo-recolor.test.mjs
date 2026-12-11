// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure <logo-recolor> block of src/editor.html in Node: palette extraction, solid fill, and per-colour swap.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const code = editor.match(/\/\/ <logo-recolor>[^\n]*\n([\s\S]*?)\/\/ <\/logo-recolor>/)[1];
const {hexToRgb, rgbToHex, defaultRecolor, normalizeRecolor, isRecolored, extractPalette, recolorPixels} =
  new Function(code + '\nreturn {hexToRgb, rgbToHex, defaultRecolor, normalizeRecolor, isRecolored, extractPalette, recolorPixels};')();

const img = (w, h, fn) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y), (y * w + x) * 4);
  return d;
};

const RED = [200, 20, 40, 255], NAVY = [20, 40, 110, 255], GOLD = [210, 170, 50, 255], CLEAR = [0, 0, 0, 0];

test('normalizeRecolor sanitizes invalid input and isRecolored detects active changes', () => {
  assert.deepEqual(normalizeRecolor(null), defaultRecolor());
  assert.equal(isRecolored(defaultRecolor()), false);

  const solid = normalizeRecolor({mode: 'solid', color: ' #C9A227 '});
  assert.equal(solid.mode, 'solid');
  assert.equal(solid.color, '#c9a227');
  assert.equal(isRecolored(solid), true);

  const sameSwap = normalizeRecolor({mode: 'swap', swaps: {'#c81428': '#c81428'}});
  assert.equal(isRecolored(sameSwap), false);

  const activeSwap = normalizeRecolor({mode: 'swap', swaps: {'#c81428': '#ff69b4', bad: '#123456'}});
  assert.deepEqual(activeSwap.swaps, {'#c81428': '#ff69b4'});
  assert.equal(isRecolored(activeSwap), true);
});

test('extractPalette finds the dominant colours and ignores transparent / masked pixels', () => {
  const W = 60, H = 40;
  const rgba = img(W, H, (x, y) => {
    if (y < 5 || y >= 35) return CLEAR;
    if (x < 20) return RED;
    if (x < 40) return NAVY;
    return GOLD;
  });
  const pal = extractPalette(rgba, null, 6);
  assert.equal(pal.length, 3);
  const hexes = pal.map(p => p.hex);
  assert.ok(hexes.includes(rgbToHex(...RED)), 'red detected');
  assert.ok(hexes.includes(rgbToHex(...NAVY)), 'navy detected');
  assert.ok(hexes.includes(rgbToHex(...GOLD)), 'gold detected');

  // When an alpha mask hides the right third (GOLD), only RED and NAVY remain
  const mask = new Uint8Array(W * H).fill(255);
  for (let y = 0; y < H; y++) for (let x = 40; x < W; x++) mask[y * W + x] = 0;
  const palMasked = extractPalette(rgba, mask, 6);
  assert.equal(palMasked.length, 2);
});

test('solid recolour replaces visible RGB cleanly, preserves alpha, and never mutates input', () => {
  const W = 20, H = 20;
  const rgba = img(W, H, (x, y) => x < 10 ? [255, 255, 255, 255] : x === 10 ? [255, 255, 255, 128] : CLEAR);
  const snap = new Uint8ClampedArray(rgba);
  const out = recolorPixels(rgba, null, {mode: 'solid', color: '#c8102e'});
  assert.ok(out);
  assert.deepEqual(rgba, snap, 'source pixels untouched');
  assert.deepEqual([...out.subarray(0, 4)], [200, 16, 46, 255]);
  assert.deepEqual([...out.subarray(10 * 4, 10 * 4 + 4)], [200, 16, 46, 128], 'semi-transparent edge alpha preserved');
  assert.deepEqual([...out.subarray(15 * 4, 15 * 4 + 4)], [0, 0, 0, 0], 'clear pixel untouched');
});

test('swap recolour shifts swapped swatch, leaves unswapped swatch intact, and preserves stitch shading', () => {
  const W = 30, H = 20;
  // Left third: RED (with a slightly darker shaded pixel at x=5,y=5); middle: NAVY; right: GOLD
  const rgba = img(W, H, (x, y) => {
    if (x === 5 && y === 5) return [185, 10, 30, 255]; // shaded red thread
    if (x < 10) return RED;
    if (x < 20) return NAVY;
    return GOLD;
  });
  const pal = [rgbToHex(...RED), rgbToHex(...NAVY), rgbToHex(...GOLD)];
  const out = recolorPixels(rgba, null, {mode: 'swap', palette: pal, swaps: {[pal[0]]: '#ff69b4'}});
  assert.ok(out);

  // Red pixel -> exact hot pink #ff69b4 (255, 105, 180)
  const pRed = [...out.subarray(0, 4)];
  assert.ok(Math.abs(pRed[0] - 255) <= 1 && Math.abs(pRed[1] - 105) <= 1 && Math.abs(pRed[2] - 180) <= 1, `got ${pRed}`);

  // Shaded red pixel stays darker than flat pink (preserves embroidery texture)
  const pShade = [...out.subarray((5 * W + 5) * 4, (5 * W + 5) * 4 + 4)];
  assert.ok(pShade[0] < pRed[0] && pShade[1] < pRed[1] && pShade[2] < pRed[2], `expected shading preserved: ${pShade} vs ${pRed}`);

  // Unswapped navy and gold pixels stay unchanged
  const pNavy = [...out.subarray(15 * 4, 15 * 4 + 4)];
  assert.ok(Math.abs(pNavy[0] - NAVY[0]) <= 1 && Math.abs(pNavy[1] - NAVY[1]) <= 1 && Math.abs(pNavy[2] - NAVY[2]) <= 1, `navy drifted: ${pNavy}`);
  const pGold = [...out.subarray(25 * 4, 25 * 4 + 4)];
  assert.ok(Math.abs(pGold[0] - GOLD[0]) <= 1 && Math.abs(pGold[1] - GOLD[1]) <= 1 && Math.abs(pGold[2] - GOLD[2]) <= 1, `gold drifted: ${pGold}`);

  // No-op swap returns null so raw bytes are kept on export
  assert.equal(recolorPixels(rgba, null, {mode: 'swap', palette: pal, swaps: {}}), null);
});

test('editor wires recolour UI controls and lossless export persistence', () => {
  for (const attr of ['data-rc-mode', 'data-rc-color', 'data-rc-hex', 'data-rc-swap', 'data-rc-clear']) {
    assert.ok(editor.includes(attr), attr);
  }
  assert.match(editor, /extras\.recolor\s*=/);
  assert.match(editor, /logoExportBytes\(pick\.src,\s*entry,\s*rc\)/);
});
