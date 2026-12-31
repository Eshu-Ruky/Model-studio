// node --test tests/patch-editor.test.mjs
// The Embroidery Studio is the editor shared with cli-anything-inkstitch, in a frame:
// what the cap page sends it, takes from it, and carries over from the first studio.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {draftToProject, editorFont, nestRings} from '../src/vector/draft.mjs';
import {createPatchEditor, directProject, letteringRequest, logoShapes, recolorProject, SEW_STEPS, sewProgress, sewsPuff, stitchPlanOf} from '../src/vector/patch-editor.mjs';
import {bakeStitchPBRForPatch} from '../src/vector/stitch-pbr.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const base = {visible: true, tx: 0, ty: 0, scaleX: 1, scaleY: 1, rotation: 0, stroke: 'none', strokeWidth: 0};
const rect = (mode, extra = {}) => ({...base, id: 'r', name: 'Box', type: 'rect', x: 156, y: 206, w: 200, h: 100, fill: '#1c2538', stitch: {mode, angle: 30, density: 4.5, stitchLength: 4, satinWidth: 4, sheen: 'rayon'}, ...extra});
const draft = (layers, hoopMm = 70) => draftToProject(JSON.stringify({version: 1, hoopMm, layers}));

test('an old drawing keeps its size, place, colours and stitches', () => {
  const p = draft([rect('tatami'), rect('hexagon', {id: 'h', fill: '#E5B82E', stitch: {mode: 'hexagon', sheen: 'metallic'}})]);
  assert.equal(p.format, 'tatami-project');
  assert.deepEqual(p.threads.map(t => [t.hex, t.finish]), [['#1C2538', undefined], ['#E5B82E', 'metallic']]);
  const [box, hex] = p.objects;
  // 200 px of the 512 px artboard on a 70 mm hoop is 27.3 mm, in the middle.
  assert.deepEqual(box.geometry.parts[0].points, [[-137, -68], [137, -68], [137, 68], [-137, 68]]);
  assert.equal(box.type, 'tatami');
  assert.equal(box.params.angleDeg, 30);
  assert.equal(box.params.rowSpacing, 4, 'the usual density becomes the usual spacing');
  assert.equal(hex.params.fillPattern, 'hexagon');
});

test('every stitch the first studio had is carried over', () => {
  const want = {brick: 'tatami', gradient: 'tatami', contour: 'contour', meander: 'tatami', cross: 'tatami', satin: 'satin', faux_merrow: 'satin', running: 'run', triple: 'run', zigzag: 'satin', double_zigzag: 'satin', e_stitch: 'run', double_rope: 'run', triple_rope: 'run'};
  for (const [mode, type] of Object.entries(want)) assert.equal(draft([rect(mode)]).objects[0].type, type, mode);
  assert.deepEqual(draft([rect('tatami_satin')]).objects.map(o => o.type), ['tatami', 'satin']);
  assert.equal(draft([rect('none')]).objects[0].visible, false, 'a shape without stitches stays hidden');
  const outline = draft([rect('satin')]).objects[0].geometry.points;
  assert.deepEqual(outline[0], outline.at(-1), 'a border goes all the way round');
});

test('drawn borders, holes, satin blocks and imported stitches are kept', () => {
  const bordered = draft([rect('tatami', {stroke: '#ff5500', strokeWidth: 10})]).objects;
  assert.deepEqual(bordered.map(o => o.type), ['tatami', 'satin']);
  assert.equal(bordered[1].params.width, 14);
  const ring = [[0, 0], [100, 0], [100, 100], [0, 100]], hole = [[30, 30], [60, 30], [60, 60], [30, 60]], island = [[40, 40], [50, 40], [50, 50], [40, 50]];
  assert.deepEqual(nestRings([ring, hole, island]).map(a => a.holes.length), [1, 0]);
  const block = draft([{...base, id: 's', type: 'satin_block', leftRail: [[200, 200], [200, 300]], rightRail: [[230, 200], [230, 300]], fill: '#ffffff', stitch: {mode: 'satin'}}]).objects[0];
  assert.equal(block.geometry.kind, 'satin');
  assert.equal(block.geometry.railB.points[0][0] - block.geometry.railA.points[0][0], 41);
  const sewn = draft([{...base, id: 'd', type: 'stitches', runs: [[[256, 256], [266, 256]], [[300, 256], [310, 256]]], fill: '#ffffff'}]).objects[0];
  assert.deepEqual(sewn.geometry.data.filter((_, i) => i % 3 === 2), [1, 0, 1, 0]);
});

test('old lettering keeps its words, in a weight its font comes in', () => {
  const [o] = draft([{...base, id: 't', type: 'text', cx: 256, cy: 256, text: 'DALLAS', fontSize: 64, fontFamily: 'Archivo Black, sans-serif', bold: true, curve: 40, fill: '#ffffff', stitch: {mode: 'satin'}}]).objects;
  assert.equal(o.geometry, undefined, 'the editor sets the letters');
  assert.equal(o.text.content, 'DALLAS');
  assert.deepEqual([o.text.font, o.text.weight], ['gf:archivo-black', 400]);
  assert.ok(o.text.arc > 0);
  assert.deepEqual(editorFont('Oswald, sans-serif', 800), {font: 'gf:oswald', weight: 700});
});

test('the first studio\'s own starter picture is not a drawing', () => {
  const starter = [{...base, id: 'starter_shield', type: 'shield'}, {...base, id: 'starter_star', type: 'star'}, {...base, id: 'starter_text', type: 'text', text: 'CAP STUDIO'}];
  assert.equal(draft(starter), null);
  assert.ok(draft([{...starter[0], tx: 5}, ...starter.slice(1)]));
  assert.equal(draft([]), null);
  assert.throws(() => draftToProject('{"bad":true}'));
});

test('quick recolour goes to the threads, and equal threads become one', () => {
  const project = {threads: [{id: 'a', hex: '#C81D25'}, {id: 'b', hex: '#1C2538'}], objects: [{thread: 'a'}, {thread: 'b'}]};
  assert.deepEqual(recolorProject(project, {mode: 'none'}), project);
  const solid = recolorProject(project, {mode: 'solid', color: '#ffffff'});
  assert.deepEqual([solid.threads.length, solid.threads[0].hex, solid.objects.map(o => o.thread)], [1, '#FFFFFF', ['a', 'a']]);
  // The picture's red is not quite the thread's.
  const swap = recolorProject(project, {mode: 'swap', swaps: {'#c01f28': '#00aa00'}}, ['#c01f28', '#1e2539']);
  assert.deepEqual(swap.threads.map(t => t.hex), ['#00AA00', '#1C2538']);
});

test('a placed design gives the cap its real stitches', () => {
  const rows = Array.from({length: 40}, (_, i) => [[0, i * 0.4], [20, i * 0.4]]);
  const plan = stitchPlanOf({stitches: [{color: '#C81D25', finish: 'metallic', runs: rows}], stitchCount: 40});
  assert.deepEqual([plan.totalStitches, plan.blocks[0].sheen, plan.blocks[0].stitchCount], [40, 'metallic', 40]);
  const w = 64, h = 52, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const bake = bakeStitchPBRForPatch({rgba, w, h, stitchPlan: plan, maxRes: 256});
  assert.ok(bake.mask.some(v => v > 0), 'thread is drawn');
  assert.ok(sewsPuff({objects: [{params: {puff: true}}]}) && !sewsPuff({objects: [{params: {}}]}));
});

test('sewn stitches land on the picture where they were sewn, cropped or not', () => {
  // A 20 x 10 mm picture of 200 x 100 px, with one satin bar at 12 to 16 mm across, 2 to 8 mm down.
  const w = 200, h = 100, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const bar = Array.from({length: 31}, (_, i) => [i % 2 ? 16 : 12, 2 + i * 0.2]);
  const stitchPlan = stitchPlanOf({widthMm: 20, heightMm: 10, stitches: [{color: '#C81D25', runs: [bar]}], stitchCount: 30});
  for (const cropBox of [null, {x0: 100, y0: 0, x1: 200, y1: 100}]) {
    const {maskAlpha: mask, width, height} = bakeStitchPBRForPatch({rgba, w, h, cropBox, stitchPlan, maxRes: 400});
    let x0 = width, x1 = -1, y0 = height, y1 = -1;
    for (let i = 0; i < mask.length; i++) if (mask[i] > 0) {
      const x = i % width, y = (i / width) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const box = cropBox || {x0: 0, x1: w}, mm = (box.x1 - box.x0) / 10 / width, left = box.x0 / 10;
    const got = [left + x0 * mm, left + x1 * mm, y0 * 10 / height, y1 * 10 / height];
    [12, 16, 2, 8].forEach((v, i) => assert.ok(Math.abs(got[i] - v) < 0.6, `${got} with ${JSON.stringify(cropBox)}`));
  }
});

test('later stitches of a colour lie over earlier ones, however many there are', () => {
  // One column sewn up and over itself: 1,500 stitches across, then one lengthwise, which must stay on top.
  const w = 200, h = 200, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const across = Array.from({length: 1501}, (_, i) => [i % 2 ? 15 : 5, 5 + i / 150]);
  const bake = runs => bakeStitchPBRForPatch({rgba, w, h, maxRes: 256, stitchPlan: stitchPlanOf({widthMm: 20, heightMm: 20, stitches: [{color: '#C81D25', runs}], stitchCount: 1501})});
  const lengthwise = [[10, 4], [10, 16]];
  const at = b => { const i = (Math.round(b.height * 0.5) * b.width + Math.round(b.width * 0.5)) * 4; return [...b.normalFlat.slice(i, i + 3)]; };
  const only = at(bake([lengthwise])), over = at(bake([across, lengthwise])), under = at(bake([lengthwise, across]));
  const off = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  assert.ok(off(only, over) < off(only, under), `${only} / ${over} / ${under}`);
});

test('the bar only moves forward, and says every step', () => {
  let last = -1;
  for (const step of Object.keys(SEW_STEPS)) for (const s of [0, 1, 10, 200]) {
    const now = sewProgress(step, s);
    assert.ok(now > last && now < 1, `${step} ${s}: ${now}`);
    last = now;
  }
});

test('a logo opens without the card and trademark sign the cap hides', () => {
  const card = {full: true, drawn: 1000, hidden: 300}, art = {full: false, drawn: 500, hidden: 0}, tm = {full: false, drawn: 20, hidden: 20};
  assert.deepEqual(logoShapes([card, art, tm], true), [false, true, false]);
  assert.deepEqual(logoShapes([card], false), [true], 'a full square logo stays');
});

test('sewing tells the page each step, then the stitches or why not', async () => {
  const heard = [], sent = [], steps = [];
  const frame = {contentWindow: {postMessage: m => sent.push(m)}, remove() {}};
  const win = {location: {origin: 'https://voidhats.com'}, document: {createElement: () => frame}, addEventListener: (_, f) => heard.push(f), setTimeout: () => 0};
  const say = data => heard.forEach(f => f({data, origin: win.location.origin, source: frame.contentWindow}));
  const ed = createPatchEditor({append() {}}, {onPlace() {}, win});
  const tick = () => new Promise(r => setImmediate(r));
  let job = ed.sew({objects: []}, s => steps.push(s));
  say({editor: 'ready'}); await tick();
  say({editor: 'sewing', ref: sent[0].ref, stage: 'shapes'});
  say({editor: 'sewing', ref: sent[0].ref, stage: 'sewing'});
  say({editor: 'sewn', ref: sent[0].ref, stitchCount: 9});
  assert.equal((await job).stitchCount, 9);
  assert.deepEqual(steps, ['shapes', 'sewing']);
  job = ed.sew({objects: []}); await tick();
  say({editor: 'sew-failed', ref: sent[1].ref, message: 'too detailed'});
  await assert.rejects(job, /too detailed/);
});

test('the page and the editor talk only to each other', async () => {
  const heard = [], sent = [], placed = [];
  const frame = {contentWindow: {postMessage: (m, to) => sent.push([m, to])}, remove() {}};
  const win = {location: {origin: 'https://voidhats.com'}, document: {createElement: () => frame}, addEventListener: (_, f) => heard.push(f), setTimeout: () => 0};
  const say = (data, origin = win.location.origin, source = frame.contentWindow) => heard.forEach(f => f({data, origin, source}));
  const ed = createPatchEditor({append() {}}, {onPlace: m => placed.push(m.name), win});
  const opening = ed.open({name: 'Crest', svg: '<svg/>'});
  say({editor: 'ready'});
  await new Promise(r => setTimeout(r));
  assert.deepEqual([sent[0][0].editor, sent[0][0].name, sent[0][1]], ['open', 'Crest', 'https://voidhats.com']);
  say({editor: 'place', name: 'other site'}, 'https://elsewhere.test');
  say({editor: 'place', name: 'other window'}, undefined, {});
  say({editor: 'place', name: 'Crest'});
  assert.deepEqual(placed, ['Crest']);
  say({editor: 'opened', ref: sent[0][0].ref, id: 'x'});
  assert.equal((await opening).id, 'x');
  const saving = ed.save({}, 'dst', 'Crest');
  await new Promise(r => setTimeout(r));
  assert.equal(sent[1][0].format, 'DST');
  say({editor: 'save-failed', ref: sent[1][0].ref, message: 'no'});
  await assert.rejects(saving, /no/);
});

test('the name builder starts the editor with the same words, font and curve', () => {
  const t = letteringRequest({text: 'RUKY', fontId: 'oswald', fontWeight: 700, thicknessBoostMm: 0.3, curve: -50, color: '#ffffff'}, 50);
  assert.deepEqual([t.content, t.font, t.weight, t.thickness], ['RUKY', 'gf:oswald', 700, 3]);
  assert.ok(t.arc < 0);
});

test('the site publishes the editor of the CLI commit its API runs', () => {
  const site = JSON.parse(read('tools/shared-editor/site.json'));
  assert.equal(site.api, 'https://api.voidhats.com');
  assert.deepEqual(site.place.spots.map(s => s.id), ['front', 'side', 'back']);
  assert.ok(existsSync(new URL('../tools/shared-editor/logo.svg', import.meta.url)));
  assert.match(read('services/inkstitch-api/Dockerfile'), /^ARG CLI_REF=[0-9a-f]{40}$/m);
  assert.ok(read('.github/workflows/pages.yml').includes('tools/shared-editor/install.sh'));
  assert.ok(read('.github/workflows/cli-update.yml').includes('deploy-workflow: pages.yml'), 'an update also publishes the site');
  assert.ok(read('services/inkstitch-api/smoke/run.sh').includes('tools/shared-editor/check.sh'), 'an update first tries the editor');
});

test('directProject builds sewable tatami-project designs for SVG logos, raster patches, and Custom Names', () => {
  // 1. Wide 2:1 SVG with a hole keeps its aspect ratio and fits 70 mm width
  const svg = '<svg viewBox="0 0 200 100"><path fill="#c81d25" d="M10,10H190V90H10ZM50,30V70H150V30Z"/></svg>';
  const fromSvg = directProject({id: 'svg-1', name: 'Crest', widthMm: 70, svgText: svg});
  assert.equal(fromSvg.format, 'tatami-project');
  assert.equal(fromSvg.removeHidden, true);
  assert.equal(fromSvg.objects.length, 1);
  assert.equal(fromSvg.objects[0].geometry.parts[0].holes.length, 1);
  const xs = fromSvg.objects[0].geometry.parts[0].points.map(p => p[0]);
  const ys = fromSvg.objects[0].geometry.parts[0].points.map(p => p[1]);
  assert.equal(Math.max(...xs) - Math.min(...xs), 700, 'fits 70 mm (700 units)');
  assert.ok(Math.abs((Math.max(...ys) - Math.min(...ys)) - 311) <= 4, 'preserves 180:80 SVG aspect ratio');

  // 2. Raster logo (like WWE Hardy Boyz) traces masked foreground pixels without opening the editor
  const w = 80, h = 80, rgba = new Uint8ClampedArray(w * h * 4), alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, p = i * 4;
      // Card background everywhere, masked out by alpha except a crimson + silver emblem in the middle
      const inOuter = x >= 14 && x < 66 && y >= 16 && y < 64;
      const inInner = x >= 26 && x < 54 && y >= 28 && y < 52;
      rgba[p] = inInner ? 215 : inOuter ? 168 : 255;
      rgba[p + 1] = inInner ? 220 : inOuter ? 24 : 255;
      rgba[p + 2] = inInner ? 226 : inOuter ? 38 : 255;
      rgba[p + 3] = 255;
      alpha[i] = inOuter ? 255 : 0;
    }
  }
  const fromRaster = directProject({id: 'wwe-1', name: 'Hardy Boyz', widthMm: 70, rgba, alpha, w, h, cropBox: {x0: 10, y0: 12, x1: 70, y1: 68}});
  assert.equal(fromRaster.format, 'tatami-project');
  assert.ok(fromRaster.objects.length >= 2 && fromRaster.threads.length >= 2, 'traces distinct foreground threads while excluding masked card');

  // 3. Custom Name with 2-colour border thread + 3D Puff
  const fromName = directProject({
    id: 'name-1',
    name: 'RUKY',
    widthMm: 70,
    textSpec: {text: 'RUKY', fontId: 'oswald', fontWeight: 700, thicknessBoostMm: 0.3, curve: 25, color: '#ffffff', outlineColor: '#ff5500', embroideryStyle: 'puff'},
  });
  assert.equal(fromName.objects.length, 2);
  assert.equal(fromName.objects[0].text.spacing, 0);
  assert.ok(fromName.objects[0].text.thickness > fromName.objects[1].text.thickness, 'border thread sits behind with wider satin stroke');
  assert.equal(sewsPuff(fromName), true);
});

test('picking logos, uploads, or Custom Names stays in the 3D hat designer and sews in the background', () => {
  const editor = read('src/editor.html');
  for (const [handler, close] of [
    ["$('psDirectGrid').onclick", '\n};'],
    ["$('lbLogos').onclick", '\n};'],
    ["$('psUploadPatch').onchange", '\n};'],
    ["$('btnApplyName')?.addEventListener('click'", '\n  });'],
  ]) {
    const at = editor.indexOf(handler);
    assert.ok(at > 0, `found ${handler}`);
    const end = editor.indexOf(close, at);
    assert.ok(end > at, `found closing ${close.trim()} for ${handler}`);
    const block = editor.slice(at, end + close.length);
    assert.ok(!block.includes('openVector('), `${handler} must not jump into Embroidery Studio`);
    assert.ok(block.includes('sewSlot('), `${handler} sews automatically in the background`);
  }
  const sewFn = editor.slice(editor.indexOf('async function sewSlot('), editor.indexOf('let sewTimer = 0;'));
  assert.ok(sewFn.indexOf('showSewing();') < sewFn.indexOf('await import('), 'sewBar appears synchronously before awaiting dynamic module import');
  assert.ok(sewFn.indexOf('try {') < sewFn.indexOf('await import('), 'dynamic module import sits inside try/catch so errors show Retry');
  assert.ok(editor.includes('data-send-embroid') && editor.includes('openVector(slot)'), 'Edit in Embroidery Studio button still opens Embroidery Studio on demand');
});
