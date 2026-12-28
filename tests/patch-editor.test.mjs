// node --test tests/patch-editor.test.mjs
// The Embroidery Studio is the editor shared with cli-anything-inkstitch, in a frame:
// what the cap page sends it, takes from it, and carries over from the first studio.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {draftToProject, editorFont, nestRings} from '../src/vector/draft.mjs';
import {createPatchEditor, letteringRequest, recolorProject, sewsPuff, stitchPlanOf} from '../src/vector/patch-editor.mjs';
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
