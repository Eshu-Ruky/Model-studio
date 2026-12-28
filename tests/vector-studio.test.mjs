// node --test tests/vector-studio.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {
  removeCornerBackground,
  quantizeColors,
  traceImageData,
  polygonToSvgPath,
  smoothPolygonPreserveCorners,
} from '../src/vector/tracer.mjs';
import {
  buildStitchPlan,
  renderStitchPlanToCanvas,
  encodeDstRecord,
  exportDST,
  exportPES,
  exportEXP,
  exportJEF,
  parseDST,
  parsePES,
  matchThreadInfo,
  offsetRing,
  roundRingCorners,
  optimizeRunsOrder,
  generateSatinBlockStitches,
  applyStitchEffects,
} from '../src/vector/stitch.mjs';
import {buildStandaloneSvg, inkRenderKey, serializeVectorProject, parseVectorProject, splitSvgSubpaths} from '../src/vector/studio.mjs';

function makeSyntheticImage(w = 64, h = 64) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      // White background
      let r = 255, g = 255, b = 255;
      // Red outer square
      if (x >= 10 && x < 54 && y >= 10 && y < 54) { r = 200; g = 28; b = 36; }
      // Navy inner circle
      if (Math.hypot(x - 32, y - 32) <= 13) { r = 28; g = 37; b = 56; }
      data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255;
    }
  }
  return {width: w, height: h, data};
}

test('removeCornerBackground clears solid white border and keeps foreground opaque', () => {
  const img = makeSyntheticImage();
  const cleaned = removeCornerBackground(img.data, img.width, img.height, 25);
  assert.equal(cleaned[3], 0, 'top-left corner should become transparent');
  const centerIdx = (32 * img.width + 32) * 4;
  assert.equal(cleaned[centerIdx + 3], 255, 'foreground center should remain opaque');
});

test('traceImageData converts a multi-color raster image into clean editable SVG path layers', () => {
  const img = makeSyntheticImage();
  const res = traceImageData(img, {colorCount: 2, removeBg: true, minArea: 20, targetWidth: 512, targetHeight: 512});
  assert.equal(res.width, 512);
  assert.equal(res.height, 512);
  assert.equal(res.layers.length, 2, 'should extract 2 foreground color layers (red square + navy circle)');
  for (const l of res.layers) {
    assert.match(l.fill, /^#[0-9a-f]{6}$/i);
    assert.ok(l.d.startsWith('M ') && l.d.endsWith('Z'), `valid closed SVG path for ${l.name}`);
    assert.ok(l.loops.length >= 1 && l.loops[0].length >= 3);
    assert.ok(l.stitch && l.stitch.mode === 'tatami');
  }
});

test('quantizeColors handles fully transparent images gracefully', () => {
  const empty = new Uint8ClampedArray(16 * 16 * 4);
  const {palette} = quantizeColors(empty, 16, 16, 4);
  assert.equal(palette.length, 0);
});

test('polygonToSvgPath supports crisp straight segments and smooth Bezier curves', () => {
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const straight = polygonToSvgPath(sq, 0);
  const smooth = polygonToSvgPath(sq, 0.8);
  assert.ok(straight.includes('L ') && !straight.includes('Q '));
  assert.ok(smooth.includes('Q ') && smooth.endsWith('Z'));
});

test('buildStitchPlan generates Tatami, Satin, Running, Tatami+Satin, and Cross stitches', () => {
  const modes = ['tatami', 'satin', 'running', 'tatami_satin', 'cross'];
  for (const mode of modes) {
    const plan = buildStitchPlan([{
      id: `l_${mode}`,
      type: 'rect',
      x: 100, y: 100, w: 120, h: 120,
      fill: '#c8ff00',
      visible: true,
      stitch: {mode, angle: 45, density: 4.5, stitchLength: 4.0, satinWidth: 3.5, sheen: 'rayon'},
    }]);
    assert.equal(plan.blocks.length, 1, `expected 1 stitch block for ${mode}`);
    assert.ok(plan.totalStitches > 20, `expected >20 stitches for ${mode}, got ${plan.totalStitches}`);
    assert.ok(plan.estMinutes >= 0);
  }
  const base = buildStitchPlan([{id: 'u0', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'tatami', underlay: 'none', angle: 45, density: 4.5, stitchLength: 4.0}}]);
  const withEdge = buildStitchPlan([{id: 'u1', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'tatami', underlay: 'edge', angle: 45, density: 4.5, stitchLength: 4.0}}]);
  const withTatami = buildStitchPlan([{id: 'u2', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'tatami', underlay: 'tatami', angle: 45, density: 4.5, stitchLength: 4.0}}]);
  assert.ok(withEdge.totalStitches > base.totalStitches, 'edge-run underlay should add stabilizing stitches');
  assert.ok(withTatami.totalStitches > base.totalStitches, 'tatami underlay should add stabilizing stitches');
  const hoop55 = buildStitchPlan([{id: 'h55', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'tatami', angle: 45, density: 4.5, stitchLength: 4.0}}], 512 / 55);
  const hoop95 = buildStitchPlan([{id: 'h95', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'tatami', angle: 45, density: 4.5, stitchLength: 4.0}}], 512 / 95);
  assert.ok(hoop95.totalStitches > hoop55.totalStitches, 'larger 95mm hoop should generate more stitches than 55mm hoop at same lines/mm');
});

test('exportDST produces a valid Tajima .DST binary with 512-byte header and END marker', () => {
  const plan = buildStitchPlan([
    {id: 'a', type: 'rect', x: 80, y: 80, w: 140, h: 140, fill: '#1c2538', visible: true, stitch: {mode: 'tatami', angle: 45, density: 4.0, stitchLength: 4.0, satinWidth: 3.5}},
    {id: 'b', type: 'star', cx: 150, cy: 150, outerR: 45, innerR: 20, spikes: 5, fill: '#c8ff00', visible: true, stitch: {mode: 'satin', angle: 0, density: 4.0, stitchLength: 4.0, satinWidth: 3.0}},
  ]);
  const dst = exportDST(plan, {label: 'TEST PATCH'});
  assert.ok(dst instanceof Uint8Array);
  assert.ok(dst.length > 512 && (dst.length - 512) % 3 === 0, 'DST body must be 3-byte aligned');
  const hdr = new TextDecoder().decode(dst.subarray(0, 128));
  assert.ok(hdr.startsWith('LA:TEST PATCH'), `header starts with LA:label, got ${hdr.slice(0, 20)}`);
  assert.ok(hdr.includes('ST:'), 'header includes stitch count');
  assert.ok(hdr.includes('CO:'), 'header includes color change count');
  // End-of-design sentinel: 0x00, 0x00, 0xF3
  assert.deepEqual([...dst.subarray(dst.length - 3)], [0x00, 0x00, 0xF3]);
});

test('encodeDstRecord sets mandatory lower bits and jump flag cleanly', () => {
  const normal = encodeDstRecord(10, -5, 0x00);
  const jump = encodeDstRecord(40, 20, 0x80);
  assert.equal(normal[2] & 0x03, 0x03);
  assert.equal(normal[2] & 0x80, 0x00);
  assert.equal(jump[2] & 0x83, 0x83);
});

test('buildStandaloneSvg emits valid standalone SVG XML for shapes, text, and paths', () => {
  const svg = buildStandaloneSvg([
    {id: 's1', type: 'shield', cx: 256, cy: 256, w: 200, h: 240, fill: '#1c2538', stroke: '#c8ff00', strokeWidth: 6, visible: true},
    {id: 't1', type: 'text', cx: 256, cy: 260, text: 'CAP & CO', fontSize: 42, curve: 30, fill: '#ffffff', visible: true},
  ]);
  assert.ok(svg.startsWith('<?xml version="1.0"'));
  assert.ok(svg.includes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"'));
  assert.ok(svg.includes('CAP &amp; CO'));
  assert.ok(svg.includes('<textPath'));
});

test('editor wires #navVector, #vectorOverlay, Patch->Vector bridge, Showcase JSON export, and landing #vector link', () => {
  const editorSrc = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
  const landingSrc = readFileSync(new URL('../src/landing.html', import.meta.url), 'utf8');
  assert.ok(editorSrc.includes('id="navVector"'));
  assert.ok(editorSrc.includes('id="vectorOverlay"'));
  assert.ok(editorSrc.includes('id="psVectorBtn"'));
  assert.ok(editorSrc.includes('id="exShowcase"'));
  assert.ok(editorSrc.includes("h === 'vector'"));
  assert.ok(editorSrc.includes("import('./vector/studio.mjs')"));
  assert.ok(landingSrc.includes('href="studio.html#vector"'));
  for (const f of ['tracer.mjs', 'stitch.mjs', 'studio.mjs']) {
    assert.ok(existsSync(new URL(`../src/vector/${f}`, import.meta.url)), `missing src/vector/${f}`);
  }
});

test('serializeVectorProject and parseVectorProject round-trip layers and hoopMm cleanly', () => {
  const layers = [
    {id: 'l1', name: 'Crest', type: 'shield', cx: 256, cy: 256, w: 200, h: 240, fill: '#1c2538', stitch: {mode: 'tatami_satin', underlay: 'edge', angle: 45}},
  ];
  const json = serializeVectorProject(layers, 95);
  const parsed = parseVectorProject(json);
  assert.equal(parsed.hoopMm, 95);
  assert.equal(parsed.layers.length, 1);
  assert.equal(parsed.layers[0].fill, '#1c2538');
  assert.equal(parsed.layers[0].stitch.underlay, 'edge');
  assert.throws(() => parseVectorProject('{"bad":true}'));
});

test('Ember stitch modes (faux_merrow, triple, zigzag, double_zigzag, e_stitch) and underlays generate valid stitches', () => {
  const modes = ['faux_merrow', 'triple', 'zigzag', 'double_zigzag', 'e_stitch'];
  for (const mode of modes) {
    const plan = buildStitchPlan([{
      id: `em_${mode}`,
      type: 'rect',
      x: 100, y: 100, w: 120, h: 120,
      fill: '#c81d25',
      visible: true,
      stitch: {mode, angle: 45, density: 4.5, stitchLength: 4.0, satinWidth: 3.5, pullComp: 0.2},
    }]);
    assert.equal(plan.blocks.length, 1, `expected 1 block for ${mode}`);
    assert.ok(plan.totalStitches > 25, `expected >25 stitches for ${mode}, got ${plan.totalStitches}`);
    assert.ok(plan.boundsMm.width > 10 && plan.boundsMm.height > 10, `expected valid boundsMm for ${mode}`);
    assert.equal(typeof plan.trims, 'number');
  }
  // Underlay types: center, contour, zigzag
  const base = buildStitchPlan([{id: 'u0', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'satin', underlay: 'none', density: 4.5, satinWidth: 3.5}}]);
  for (const u of ['center', 'contour', 'zigzag']) {
    const withU = buildStitchPlan([{id: `u_${u}`, type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#fff', visible: true, stitch: {mode: 'satin', underlay: u, density: 4.5, satinWidth: 3.5}}]);
    assert.ok(withU.totalStitches > base.totalStitches, `${u} underlay should add stabilizing stitches`);
  }
});

test('offsetRing, pullComp, insetMm, and splitSatin adjust stitch geometry accurately', () => {
  const sq = [[100, 100], [200, 100], [200, 200], [100, 200]];
  const expanded = offsetRing(sq, 10);
  const w0 = Math.max(...sq.map(p => p[0])) - Math.min(...sq.map(p => p[0]));
  const w1 = Math.max(...expanded.map(p => p[0])) - Math.min(...expanded.map(p => p[0]));
  assert.ok(w1 > w0 + 10, 'positive offsetRing should expand polygon');

  const noInset = buildStitchPlan([{id: 'i0', type: 'rect', x: 100, y: 100, w: 140, h: 140, fill: '#fff', visible: true, stitch: {mode: 'tatami', insetMm: 0, pullComp: 0}}]);
  const outset = buildStitchPlan([{id: 'i1', type: 'rect', x: 100, y: 100, w: 140, h: 140, fill: '#fff', visible: true, stitch: {mode: 'tatami', insetMm: 2.0, pullComp: 0.5}}]);
  assert.ok(outset.boundsMm.width > noInset.boundsMm.width, 'positive insetMm + pullComp should widen stitched bounds');

  const unsplit = buildStitchPlan([{id: 's0', type: 'rect', x: 100, y: 100, w: 140, h: 140, fill: '#fff', visible: true, stitch: {mode: 'satin', satinWidth: 9.0, splitSatin: false}}]);
  const split = buildStitchPlan([{id: 's1', type: 'rect', x: 100, y: 100, w: 140, h: 140, fill: '#fff', visible: true, stitch: {mode: 'satin', satinWidth: 9.0, splitSatin: true, splitMaxMm: 5.0}}]);
  assert.ok(split.totalStitches > unsplit.totalStitches, 'splitSatin should insert intermediate needle points on wide satin columns');
});

test('matchThreadInfo and exportPES produce valid Brother #PES0001 binary with PEC color changes and terminator', () => {
  const info = matchThreadInfo('#c81d25');
  assert.equal(info.brand, 'Madeira');
  assert.equal(info.code, '1839');

  const plan = buildStitchPlan([
    {id: 'a', type: 'rect', x: 80, y: 80, w: 140, h: 140, fill: '#1c2538', visible: true, stitch: {mode: 'tatami', angle: 45, density: 4.0, stitchLength: 4.0}},
    {id: 'b', type: 'star', cx: 150, cy: 150, outerR: 45, innerR: 20, spikes: 5, fill: '#c8ff00', visible: true, stitch: {mode: 'faux_merrow', density: 4.0, satinWidth: 3.5}},
  ]);
  const pes = exportPES(plan, {label: 'CAP TEST'});
  assert.ok(pes instanceof Uint8Array);
  assert.ok(pes.length > 570, 'PES must contain PES header + 532-byte PEC header + stitch bytes');
  assert.equal(new TextDecoder().decode(pes.subarray(0, 8)), '#PES0001');
  const dv = new DataView(pes.buffer, pes.byteOffset, pes.byteLength);
  assert.equal(dv.getUint32(8, true), 38, 'PEC offset should be 38');
  assert.equal(pes[38 + 48], 1, '2 colors -> colorCount - 1 = 1');
  assert.equal(pes[pes.length - 1], 0xFF, 'PEC stitch stream must end with 0xFF');
});

test('Phase 2 fills/outlines (contour, meander, double_rope, triple_rope), roundRingCorners, and optimizeRunsOrder', () => {
  for (const mode of ['contour', 'meander', 'double_rope', 'triple_rope']) {
    const plan = buildStitchPlan([{
      id: `p2_${mode}`,
      type: 'rect',
      x: 100, y: 100, w: 140, h: 140,
      fill: '#0ea5e9',
      visible: true,
      stitch: {mode, density: 4.5, stitchLength: 4.0, satinWidth: 3.5, roundCornersMm: 2.0},
    }], 5.12, {autoRoute: true, centerOutCap: true});
    assert.equal(plan.blocks.length, 1, `expected 1 block for ${mode}`);
    assert.ok(plan.totalStitches > 30, `expected >30 stitches for ${mode}, got ${plan.totalStitches}`);
  }

  const sq = [[100, 100], [200, 100], [200, 200], [100, 200]];
  const rounded = roundRingCorners(sq, 15, true);
  assert.ok(rounded.length > sq.length, 'roundRingCorners should insert arc vertices');

  const scattered = [
    [[400, 400], [420, 400]],
    [[250, 250], [260, 250]],
    [[262, 250], [275, 250]],
  ];
  const opt = optimizeRunsOrder(scattered, {centerOut: true, cx: 256, cy: 256});
  assert.equal(opt.length, 3);
  assert.equal(opt[0][0][0], 250, 'centerOut should start closest to cap center');
});

test('parseDST and parsePES round-trip exported binary machine files into playable stitch layers', () => {
  const plan = buildStitchPlan([
    {id: 'a', type: 'rect', x: 100, y: 100, w: 120, h: 120, fill: '#1c2538', visible: true, stitch: {mode: 'tatami', density: 3.5, stitchLength: 4.0}},
    {id: 'b', type: 'star', cx: 200, cy: 200, outerR: 40, innerR: 18, spikes: 5, fill: '#c81d25', visible: true, stitch: {mode: 'satin', density: 3.5, satinWidth: 3.0}},
  ]);

  const dstBytes = exportDST(plan, {label: 'ROUNDTRIP'});
  const dstParsed = parseDST(dstBytes);
  assert.equal(dstParsed.format, 'DST');
  assert.equal(dstParsed.layers.length, 2, 'DST should decode 2 color blocks');
  assert.ok(dstParsed.totalStitches > 100, 'DST should decode stitches');
  const dstReplan = buildStitchPlan(dstParsed.layers);
  assert.equal(dstReplan.blocks.length, 2);

  const pesBytes = exportPES(plan, {label: 'ROUNDTRIP'});
  const pesParsed = parsePES(pesBytes);
  assert.equal(pesParsed.format, 'PES');
  assert.equal(pesParsed.layers.length, 2, 'PES should decode 2 color blocks');
  assert.equal(pesParsed.layers[1].fill, '#c81d25', 'PES should preserve Madeira/PEC crimson color');
  assert.ok(pesParsed.totalStitches > 100, 'PES should decode stitches');
  const pesReplan = buildStitchPlan(pesParsed.layers);
  assert.equal(pesReplan.blocks.length, 2);
});

test('Phase 3 Satin Blocks (dual-rail variable-width) and Feathering / Hand Stitch effects', () => {
  const leftRail = [[100, 120], [180, 140], [260, 110]];
  const rightRail = [[100, 170], [180, 220], [260, 160]];
  const directRuns = generateSatinBlockStitches(leftRail, rightRail, {spacing: 2.2, pullCompPx: 1.5, splitMaxPx: 30, underlay: 'center'});
  assert.ok(directRuns.length >= 2, 'should include center underlay + main satin column');

  const sbLayer = {
    id: 'sb1',
    type: 'satin_block',
    leftRail,
    rightRail,
    fill: '#c8ff00',
    visible: true,
    stitch: {mode: 'satin', density: 4.5, pullComp: 0.3, splitSatin: true, splitMaxMm: 6.0, underlay: 'contour', featherMm: 1.5, handStitch: 40},
  };
  const plan = buildStitchPlan([sbLayer]);
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].mode, 'satin_block');
  assert.ok(plan.totalStitches > 60, `expected >60 stitches for satin_block, got ${plan.totalStitches}`);

  const svg = buildStandaloneSvg([sbLayer]);
  assert.ok(svg.includes('<polygon points='), 'satin_block should emit closed SVG polygon');

  const raw = [[[100, 100], [150, 100], [200, 100]]];
  const effected = applyStitchEffects(raw, {featherPx: 10, handStitch: 0.8});
  assert.ok(effected[0][0][0] < 100, 'feathering should extend start point outward');
  assert.ok(effected[0][2][0] > 200, 'feathering should extend end point outward');
  assert.notEqual(effected[0][1][1], 100, 'handStitch should jitter interior needle points');
});

test('Phase 4 fills (brick, gradient, hexagon) and Melco .EXP / Janome .JEF binary exporters', () => {
  for (const mode of ['brick', 'gradient', 'hexagon']) {
    const plan = buildStitchPlan([{
      id: `p4_${mode}`,
      type: 'rect',
      x: 100, y: 100, w: 150, h: 150,
      fill: '#1f5940',
      visible: true,
      stitch: {mode, angle: 45, density: 4.5, stitchLength: 4.0},
    }]);
    assert.equal(plan.blocks.length, 1, `expected 1 block for ${mode}`);
    assert.ok(plan.totalStitches > 40, `expected >40 stitches for ${mode}, got ${plan.totalStitches}`);
  }

  const plan = buildStitchPlan([
    {id: 'a', type: 'rect', x: 90, y: 90, w: 120, h: 120, fill: '#1c2538', visible: true, stitch: {mode: 'brick', density: 4.0}},
    {id: 'b', type: 'star', cx: 180, cy: 180, outerR: 42, innerR: 18, spikes: 5, fill: '#e5b82e', visible: true, stitch: {mode: 'satin', density: 4.0}},
  ]);

  const exp = exportEXP(plan);
  assert.ok(exp instanceof Uint8Array && exp.length > 40);
  assert.deepEqual([...exp.subarray(exp.length - 2)], [0x80, 0x10], 'EXP must end with 0x80 0x10');

  const jef = exportJEF(plan);
  assert.ok(jef instanceof Uint8Array && jef.length > 140);
  const dv = new DataView(jef.buffer, jef.byteOffset, jef.byteLength);
  assert.equal(dv.getUint32(0, true), 116 + 2 * 8, 'JEF stitch offset should match 116 + colors*8');
  assert.equal(dv.getUint32(24, true), 2, 'JEF header should record 2 colors');
  assert.deepEqual([...jef.subarray(jef.length - 2)], [0x80, 0x10], 'JEF must end with 0x80 0x10');
});

test('smoothPolygonPreserveCorners keeps sharp corners crisp while smoothing gentle curves', () => {
  const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const kept = smoothPolygonPreserveCorners(square, 2);
  assert.equal(kept.length, 4, '90-degree square corners should remain un-subdivided');

  const octagon = Array.from({length: 8}, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return [Math.cos(a) * 100, Math.sin(a) * 100];
  });
  const smoothed = smoothPolygonPreserveCorners(octagon, 1);
  assert.ok(smoothed.length > octagon.length, 'gentle octagon vertices should be subdivided smoothly');
});

test('renderStitchPlanToCanvas renders distinct Flat and 3D Puff passes and UI exposes Flat/3D Puff switchers', () => {
  const plan = buildStitchPlan([
    {id: 'w', type: 'rect', x: 80, y: 80, w: 120, h: 120, fill: '#ffffff', visible: true, stitch: {mode: 'tatami_satin', angle: 0, density: 5.0}},
  ]);
  const makeMockCtx = () => {
    const calls = {strokes: [], fills: [], shadowBlurs: []};
    return {
      calls,
      lineCap: '', lineJoin: '', strokeStyle: '', fillStyle: '', lineWidth: 1,
      shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
      clearRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {},
      stroke() { calls.strokes.push({style: this.strokeStyle, lw: this.lineWidth}); if (this.shadowBlur) calls.shadowBlurs.push(this.shadowBlur); },
      fill() { calls.fills.push({style: this.fillStyle}); },
    };
  };
  const flatCtx = makeMockCtx();
  renderStitchPlanToCanvas(flatCtx, plan, 512, 512, {renderStyle: 'flat'});
  const puffCtx = makeMockCtx();
  renderStitchPlanToCanvas(puffCtx, plan, 512, 512, {renderStyle: 'puff'});

  assert.ok(flatCtx.calls.strokes.some(s => s.style !== '#ffffff'), 'white thread must include non-pure-white shaded body/groove strokes');
  assert.ok(flatCtx.calls.fills.length >= 1, 'needle-entry dimple pass should execute');
  assert.ok(puffCtx.calls.strokes.length > flatCtx.calls.strokes.length, '3D Puff should add foam crown highlight pass');
  assert.ok(Math.max(...puffCtx.calls.shadowBlurs) > Math.max(...flatCtx.calls.shadowBlurs), '3D Puff should cast deeper shadow than Flat');

  const studioSrc = readFileSync(new URL('../src/vector/studio.mjs', import.meta.url), 'utf8');
  const editorSrc = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
  assert.ok(studioSrc.includes('data-emb-style="flat"') && studioSrc.includes('data-emb-style="puff"'), 'Vector Studio should expose Flat / 3D Puff toggle');
  assert.ok(editorSrc.includes('data-emb-relief="flat"') && editorSrc.includes('data-emb-relief="puff"'), 'Cap logo slots should expose Flat / 3D Puff toggle');
});

test('Embroidery Studio receives quick-recoloured patch pixels and exposes Front/Side/Back cap patch switcher', () => {
  const studioSrc = readFileSync(new URL('../src/vector/studio.mjs', import.meta.url), 'utf8');
  const editorSrc = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');

  assert.ok(editorSrc.includes('function getRecoloredLogoUrl(') && editorSrc.includes('recolorPixels(entry.rgba, entry.alpha') && editorSrc.includes('putImageData(new ImageData(rgba, w, h)'), 'getRecoloredLogoUrl should bake recolorPixels onto an offscreen canvas');
  assert.ok(editorSrc.includes('function getCapSlotPatch(') && editorSrc.includes('getCapSlotPatch:') && editorSrc.includes('getCapSlotsStatus:'), 'editor should wire getCapSlotPatch and getCapSlotsStatus callbacks');
  assert.ok(studioSrc.includes('id="vsCapSlots"') && studioSrc.includes('data-cap-slot="front"') && studioSrc.includes('data-cap-slot="side"') && studioSrc.includes('data-cap-slot="back"'), 'Embroidery Studio should expose Front/Side/Back patch switcher');
  assert.ok(studioSrc.includes('syncCapSlots'), 'Embroidery Studio should sync slot indicators and target slot');
});

test('3D caps default to physical raised 3D Puff shells, support Custom Name variable-thickness fonts, and wire hosted Ink/Stitch CLI API', () => {
  const studioSrc = readFileSync(new URL('../src/vector/studio.mjs', import.meta.url), 'utf8');
  const editorSrc = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
  const landingSrc = readFileSync(new URL('../src/landing.html', import.meta.url), 'utf8');
  const apiMain = readFileSync(new URL('../services/inkstitch-api/app/main.py', import.meta.url), 'utf8');
  const apiEngine = readFileSync(new URL('../services/inkstitch-api/app/engine.py', import.meta.url), 'utf8');

  // Physical 3D Puff default & multi-shell extrusion (never call baseGeo.clone() on DecalGeometry!)
  assert.ok(editorSrc.includes("const isPuff = picks[slot]?.embroideryStyle !== 'flat'"), 'Custom Studio patches default to 3D Puff');
  assert.ok(editorSrc.includes('function liftDecalGeo(') && editorSrc.includes('new THREE.BufferGeometry().copy(baseGeo)') && !/=\s*baseGeo\.clone\s*\(/.test(editorSrc) && editorSrc.includes('dm.userData.exportBase = true'), 'Custom Studio lifts DecalGeometry via BufferGeometry.copy (never baseGeo.clone) while preserving single exportBase');
  assert.ok(landingSrc.includes('function liftHeroDecal(') && landingSrc.includes('new THREE.BufferGeometry().copy(baseGeo)') && !/=\s*baseGeo\.clone\s*\(/.test(landingSrc) && landingSrc.includes('wallSteps'), 'Homepage hero 3D cap lifts DecalGeometry via BufferGeometry.copy (never baseGeo.clone)');
  assert.ok(studioSrc.includes("embroideryStyle: 'puff'"), 'Embroidery Studio defaults to 3D Puff');

  // Custom Name / Monogram builder + variable-thickness fonts + border thread + quick presets
  assert.ok(editorSrc.includes('id="nameBuilder"') && editorSrc.includes('id="nameWeight"') && editorSrc.includes('id="nameBoost"') && editorSrc.includes('id="nameOutlineOn"') && editorSrc.includes('id="namePresets"'), 'Patch Studio exposes Custom Name, variable Thickness, Boldness, Border Thread, and quick presets');
  assert.ok(studioSrc.includes('id="vsFontWeight"') && studioSrc.includes('id="vsFontBoost"') && studioSrc.includes('openWithTextSpec'), 'Embroidery Studio exposes variable font weight, thickness boost, and openWithTextSpec');

  // Hosted Ink/Stitch CLI integration, direct Export panel machine files (.DST/.PES/.EXP/.JEF), batch export & Tech-Pack
  assert.ok(studioSrc.includes('id="vsInkRender"') && studioSrc.includes('/api/render') && studioSrc.includes('inkstitchVerified'), 'Embroidery Studio wires hosted Ink/Stitch CLI render & apply handoff');
  assert.ok(editorSrc.includes('data-ink-dl=') && editorSrc.includes('INK/STITCH RENDER'), 'Custom Studio slot cards surface Ink/Stitch Verified production stitch downloads');
  assert.ok(editorSrc.includes('id="exPatchSection"') && editorSrc.includes('data-ex-mach="dst"') && editorSrc.includes('data-ex-mach="pes"') && editorSrc.includes('data-ex-mach="exp"') && editorSrc.includes('data-ex-mach="jef"') && editorSrc.includes('async function exportCapPatchMachine(') && editorSrc.includes('async function exportProductionTechPack('), 'Main Export tab provides direct .DST/.PES/.EXP/.JEF, batch All .DST, and Production Tech-Pack export');
  assert.ok(apiMain.includes('/api/render') && apiEngine.includes('cli-anything-inkstitch') && apiEngine.includes('tools", "puff"'), 'Hosted Ink/Stitch API wraps cli-anything-inkstitch with 3D puff support');
});

test('Hybrid Vectorization: splitSvgSubpaths preserves VTracer relative holes and studio/editor/API wire sidecar & Cloud VTracer SVGs', () => {
  // Compound path with VTracer relative m after Z (resets to previous subpath start)
  const subs = splitSvgSubpaths('M519,768c1,0,2,0,3,0Zm-18,0c1,0,2,0,3,0Zm-3,18c0,-5,0,-10,0,-16Z');
  assert.equal(subs.length, 3);
  assert.ok(subs[0].startsWith('M519,768'));
  assert.ok(subs[1].startsWith('M501,768'), `expected M501,768 (519-18), got ${subs[1]}`);
  assert.ok(subs[2].startsWith('M498,786'), `expected M498,786 (501-3, 768+18), got ${subs[2]}`);

  const studioSrc = readFileSync(new URL('../src/vector/studio.mjs', import.meta.url), 'utf8');
  const editorSrc = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
  const apiMain = readFileSync(new URL('../services/inkstitch-api/app/main.py', import.meta.url), 'utf8');
  const apiEngine = readFileSync(new URL('../services/inkstitch-api/app/engine.py', import.meta.url), 'utf8');
  const apiReqs = readFileSync(new URL('../services/inkstitch-api/requirements.txt', import.meta.url), 'utf8');

  assert.ok(studioSrc.includes('export function parseSvgToLayers('), 'parseSvgToLayers should be exported');
  assert.ok(studioSrc.includes('async function loadSvgUrl(') && studioSrc.includes('opts.svgUrl'), 'Embroidery Studio should prefer sidecar svgUrl');
  assert.ok(studioSrc.includes('id="vsVtraceBtn"') && studioSrc.includes('/api/vectorize'), 'Embroidery Studio should expose Cloud VTracer SVG button');
  assert.ok(editorSrc.includes('svgUrl: !isRecolored(recolor[slot])') && editorSrc.includes('class="svg-tag"') && editorSrc.includes('studio.parseSvgToLayers('), 'Editor should pass sidecar svgUrl, show SVG badge, and prefer SVG in direct machine export');
  assert.ok(existsSync(new URL('../services/inkstitch-api/app/vectorizer.py', import.meta.url)), 'missing services/inkstitch-api/app/vectorizer.py');
  assert.ok(apiMain.includes('/api/vectorize') && apiEngine.includes('vectorize_data_url') && apiReqs.includes('vtracer'), 'Ink/Stitch API should expose /api/vectorize and pre-vectorize PNGs with vtracer');
});

test('inkRenderKey changes with every edit that changes the design, and only then', () => {
  const layers = [{id: 'a', name: 'Crest', type: 'rect', x: 1, y: 1, w: 9, h: 9, fill: '#fff', stitch: {mode: 'satin', angle: 0}}];
  const base = inkRenderKey(layers, {hoopMm: 70, embroideryStyle: 'puff'});
  const edit = patch => inkRenderKey([{...layers[0], ...patch}], {hoopMm: 70, embroideryStyle: 'puff'});
  assert.equal(edit({name: 'Renamed', locked: true}), base);
  assert.notEqual(edit({tx: 2}), base);
  assert.notEqual(edit({fill: '#000'}), base);
  assert.notEqual(edit({stitch: {mode: 'satin', angle: 30}}), base);
  assert.notEqual(edit({visible: false}), base);
  assert.notEqual(inkRenderKey(layers, {hoopMm: 95, embroideryStyle: 'puff'}), base);
  assert.notEqual(inkRenderKey(layers, {hoopMm: 70, embroideryStyle: 'flat'}), base);
});
