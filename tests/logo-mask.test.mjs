// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure <logo-mask> block of src/editor.html in Node: the card behind a logo is cut, the logo is kept.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const code = editor.match(/\/\/ <logo-mask>[^\n]*\n([\s\S]*?)\/\/ <\/logo-mask>/)[1];
const {backgroundMask, contentBox} = new Function(code + '\nreturn {backgroundMask, contentBox};')();

// w x h RGBA image filled by fn(x, y) -> [r, g, b, a]
const img = (w, h, fn) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y), (y * w + x) * 4); return d; };
const W = 120, H = 80;
const NAVY = [2, 28, 44, 255], RED = [190, 12, 47, 255], CREAM = [250, 246, 235, 255], FRAME = [21, 17, 18, 255], CLEAR = [255, 255, 255, 0];
// a "cap logo" card: 2px clear, 2px dark frame, navy background, a red square with a navy hole in the middle
const card = img(W, H, (x, y) => {
  const e = Math.min(x, y, W - 1 - x, H - 1 - y);
  if (e < 2) return CLEAR; if (e < 4) return FRAME;
  if (x >= 40 && x < 80 && y >= 20 && y < 60) return x >= 55 && x < 65 && y >= 35 && y < 45 ? NAVY : RED;
  return NAVY;
});

test('the card background and frame are cut, the logo stays', () => {
  const a = backgroundMask(card, W, H);
  assert.ok(a);
  assert.equal(a[0], 0, 'clear corner');
  assert.equal(a[3 * W + 3], 0, 'frame');
  assert.equal(a[10 * W + 10], 0, 'navy card');
  assert.equal(a[30 * W + 50], 255, 'red logo');
});

test('background colour enclosed by the logo is kept (only colour connected to the edge is cut)', () => {
  const a = backgroundMask(card, W, H);
  assert.equal(a[40 * W + 60], 255, 'navy hole inside the red square');
});

test('the visible box is the logo only', () => {
  assert.deepEqual(contentBox(backgroundMask(card, W, H), W, H), {x0: 40, y0: 20, x1: 80, y1: 60});
});

test('a transparent PNG gets no mask; its box comes from its own alpha', () => {
  const png = img(W, H, (x, y) => (x >= 30 && x < 50 && y >= 10 && y < 70 ? RED : CLEAR));
  assert.equal(backgroundMask(png, W, H), null);
  assert.deepEqual(contentBox(png, W, H, 4, 3), {x0: 30, y0: 10, x1: 50, y1: 70});
});

test('a two-colour card (side panels) loses both colours; a logo touching the edge in one spot keeps its colour', () => {
  // red side stripes, cream middle, red logo in the middle; a small red mark touches the top edge
  const twoTone = img(W, H, (x, y) => {
    const e = Math.min(x, y, W - 1 - x, H - 1 - y);
    if (e < 2) return CLEAR; if (e < 4) return FRAME;
    if (x < 14 || x >= W - 14) return RED;
    if (x >= 50 && x < 70 && y >= 25 && y < 55) return RED;
    if (x >= 58 && x < 62 && y < 12) return NAVY;
    return CREAM;
  });
  const a = backgroundMask(twoTone, W, H);
  assert.equal(a[40 * W + 6], 0, 'red stripe');
  assert.equal(a[40 * W + 30], 0, 'cream');
  assert.equal(a[40 * W + 60], 255, 'red logo, not connected to the stripes');
  assert.equal(a[6 * W + 60], 255, 'small mark touching the edge is not a background colour');
});

test('tightly-cropped logo and bottom lettering grazing the edge on white keep all red pixels opaque', () => {
  const WHITE = [255, 255, 255, 255];
  // Mimics Atlanta Hawks 1972-1994: red circle + bottom wordmark touching within 1px of top/right/bottom edges
  const tight = img(W, H, (x, y) => {
    const r = Math.hypot(x - 60, y - 34);
    if (r >= 26 && r <= 34) return RED;          // outer red ring grazing top edge
    if (y >= H - 8 && x >= 18 && x < W - 18) return RED; // bottom wordmark grazing bottom edge (~15% of ring)
    return WHITE;
  });
  const a = backgroundMask(tight, W, H);
  assert.ok(a);
  assert.equal(a[0], 0, 'white corner cut away');
  assert.equal(a[2 * W + 60], 255, 'top of red outer ring kept');
  assert.equal(a[(H - 3) * W + 60], 255, 'bottom red wordmark kept');
});

test('small enclosed white letter counters on a white card are punched out while large white regions stay opaque', () => {
  const WHITE = [255, 255, 255, 255];
  // Red letter 'O' with a small 6x6 white hole (0.37% of image) + big red box with a 30x30 white center (9.4% of image)
  const logo = img(W, H, (x, y) => {
    if (x >= 10 && x < 26 && y >= 20 && y < 36) return (x >= 15 && x < 21 && y >= 25 && y < 31) ? WHITE : RED;
    if (x >= 50 && x < 100 && y >= 15 && y < 65) return (x >= 60 && x < 90 && y >= 25 && y < 55) ? WHITE : RED;
    return WHITE;
  });
  const a = backgroundMask(logo, W, H);
  assert.ok(a);
  assert.equal(a[28 * W + 18], 0, 'small white letter counter inside O is punched out');
  assert.equal(a[40 * W + 75], 255, 'large intentional white interior stays opaque');
});

// strayMask: a see-through logo with a thin stroke left along the bottom edge by the source page
const {strayMask} = new Function(code + '\nreturn {strayMask};')();
const DOT = [40, 40, 40, 255];
const stray = img(W, H, (x, y) => {
  if (y === H - 1 && x < 20) return DOT;                        // 1 px stroke along the bottom edge
  if ((x - 60) ** 2 + (y - 38) ** 2 < 30 ** 2) return RED;       // the logo: a disc
  if (y === 2 && x >= 55 && x < 65) return DOT;                   // thin line near the top edge but not the logo... still an edge stroke
  return CLEAR;
});

test('a thin stroke on the edge of a see-through logo is hidden, the logo stays', () => {
  const a = strayMask(stray, W, H);
  assert.ok(a);
  assert.equal(a[(H - 1) * W + 10], 0, 'bottom stroke hidden');
  assert.equal(a[2 * W + 60], 0, 'top edge stroke hidden');
  assert.equal(a[38 * W + 60], 255, 'logo kept');
  assert.deepEqual(contentBox(a, W, H), {x0: 31, y0: 9, x1: 90, y1: 68});
});

test('a see-through logo with nothing stray is left alone', () => {
  const clean = img(W, H, (x, y) => (x - 60) ** 2 + (y - 40) ** 2 < 30 ** 2 ? RED : CLEAR);
  assert.equal(strayMask(clean, W, H), null);
});

test('a logo that fills the image to its edges is not cut', () => {
  const full = img(W, H, () => RED);
  assert.equal(strayMask(full, W, H), null);
});

// trademarkMask: isolated tiny ® / ™ mark in the bottom-right is hidden; rows of letters and top-left marks are kept
const {trademarkMask} = new Function(code + '\nreturn {trademarkMask};')();

test('isolated tiny ®/™ mark in the bottom-right corner is hidden while the logo stays', () => {
  const S = 200;
  const logoWithTM = img(S, S, (x, y) => {
    if ((x - 95) ** 2 + (y - 95) ** 2 < 70 ** 2) return RED;          // main logo
    if (x >= 165 && x <= 168 && y >= 168 && y <= 173) return DOT;     // tiny 'T'
    if (x >= 170 && x <= 174 && y >= 168 && y <= 173) return DOT;     // tiny 'M'
    return CLEAR;
  });
  const a = trademarkMask(logoWithTM, S, S);
  assert.ok(a);
  assert.equal(a[170 * S + 166], 0, 'T hidden');
  assert.equal(a[170 * S + 172], 0, 'M hidden');
  assert.equal(a[95 * S + 95], 255, 'main logo kept');
});

test('a row of 3+ small letters at the bottom-right is not mistaken for a trademark mark', () => {
  const S = 200;
  const withText = img(S, S, (x, y) => {
    if ((x - 95) ** 2 + (y - 80) ** 2 < 65 ** 2) return RED;
    for (const lx of [140, 148, 156, 164]) {
      if (x >= lx && x <= lx + 4 && y >= 168 && y <= 173) return DOT;
    }
    return CLEAR;
  });
  assert.equal(trademarkMask(withText, S, S), null);
});
