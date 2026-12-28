// node --test tests/*.test.mjs   (no dependencies)
// Verifies Tier 2 Real Stitch-Rendered Logo Textures (src/vector/stitch-pbr.mjs) and its wiring
// in src/editor.html, src/landing.html, and src/vector/studio.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {
  sampleSvgPathToLoops,
  parseSvgForStitchPBR,
  buildPBRStitchPlan,
  bakeStitchPBRFromPlan,
  bakeStitchPBRFromDST,
  bakeStitchPBRForPatch,
  recolorStitchBake,
  computeStitchTexDims,
} from '../src/vector/stitch-pbr.mjs';
import {buildStitchPlan, exportDST} from '../src/vector/stitch.mjs';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../src/landing.html', import.meta.url), 'utf8');
const studio = readFileSync(new URL('../src/vector/studio.mjs', import.meta.url), 'utf8');
const recolorCode = editor.match(/\/\/ <logo-recolor>[^\n]*\n([\s\S]*?)\/\/ <\/logo-recolor>/)[1];
const {recolorPixels} = new Function(recolorCode + '\nreturn {recolorPixels};')();

test('sampleSvgPathToLoops and parseSvgForStitchPBR parse compound VTracer SVGs with holes without DOM', () => {
  const compound = 'M10,10L90,10L90,90L10,90Zm20,20l40,0l0,40l-40,0Z';
  const loops = sampleSvgPathToLoops(compound, 4);
  assert.equal(loops.length, 2, 'preserves outer boundary and relative inner hole');
  assert.ok(loops[0].length >= 4 && loops[1].length >= 4);

  const dodgersSvg = readFileSync(new URL('../assets/logos-svg/mlb/los-angeles-dodgers/primary-2012-present.svg', import.meta.url), 'utf8');
  const parsed = parseSvgForStitchPBR(dodgersSvg, {outW: 256, outH: 256});
  assert.ok(parsed.layers.length >= 10, `expected >= 10 parsed Dodgers layers, got ${parsed.layers.length}`);
  assert.ok(parsed.layers.some(l => l.loops.length > 1), 'preserves multi-loop compound holes from Dodgers SVG');
});

test('buildPBRStitchPlan classifies narrow bars as satin and broad shapes as tatami + satin border', () => {
  const layers = [
    {
      id: 'thin_bar',
      type: 'path',
      fill: '#ffffff',
      loops: [[[20, 100], [230, 100], [230, 114], [20, 114]]],
      closed: true,
    },
    {
      id: 'broad_square',
      type: 'path',
      fill: '#cc0027',
      loops: [[[40, 40], [220, 40], [220, 220], [40, 220]]],
      closed: true,
    },
  ];
  const plan = buildPBRStitchPlan(layers, 256, 256, {embroideryStyle: 'puff'});
  assert.equal(plan.blocks.length, 2);
  assert.ok(plan.blocks[0].mode === 'satin' || plan.blocks[0].mode === 'satin_fill', `expected satin mode for thin bar, got ${plan.blocks[0].mode}`);
  assert.equal(plan.blocks[1].mode, 'tatami_satin', 'broad shape uses tatami fill + satin edge border');
  assert.ok(plan.totalStitches > 100, `expected substantial stitch count, got ${plan.totalStitches}`);
});

test('bakeStitchPBRFromPlan renders cylindrical thread normals, needle dimples, directional anisotropy, and overlap shadows', () => {
  // Two crossing stitch blocks: horizontal red fill under vertical white satin stitches
  const horizRuns = [];
  for (let y = 32; y <= 96; y += 5) horizRuns.push([[20, y], [64, y], [108, y]]);
  const vertRuns = [];
  for (let x = 52; x <= 76; x += 5) vertRuns.push([[x, 20], [x, 108]]);

  const plan = {
    blocks: [
      {layerId: 'red', color: '#c8102e', mode: 'tatami', sheen: 'rayon', runs: horizRuns, stitchCount: horizRuns.length * 2},
      {layerId: 'white', color: '#ffffff', mode: 'satin', sheen: 'rayon', runs: vertRuns, stitchCount: vertRuns.length},
    ],
    totalStitches: horizRuns.length * 2 + vertRuns.length,
  };

  const bake = bakeStitchPBRFromPlan(plan, {width: 128, height: 128, threadRadiusPx: 2.6, embroideryStyle: 'puff'});
  const bytes = 128 * 128 * 4;
  for (const k of ['albedo', 'albedoGL', 'baseRgba', 'normalFlat', 'normalPuff', 'roughness', 'anisotropy', 'ao', 'puffDome', 'puffShadow', 'mask']) {
    assert.equal(bake[k].length, bytes, `${k} matches 128x128 RGBA size`);
  }

  // Check horizontal red stitch region (x=36, y=64 -> bottom-up GL row = 127-64 = 63)
  const glIdx = (x, y) => ((128 - 1 - y) * 128 + x) * 4;
  // Horizontal thread normal should vary strongly in Y across its cylinder cross-section
  let minNy = 255, maxNy = 0, minRough = 255, maxRough = 0, minAO = 255;
  for (let y = 59; y <= 69; y++) {
    const o = glIdx(36, y);
    if (bake.mask[o] < 20) continue;
    minNy = Math.min(minNy, bake.normalFlat[o + 1]);
    maxNy = Math.max(maxNy, bake.normalFlat[o + 1]);
    minRough = Math.min(minRough, bake.roughness[o]);
    maxRough = Math.max(maxRough, bake.roughness[o]);
    minAO = Math.min(minAO, bake.ao[o]);
  }
  assert.ok(minNy < 95 && maxNy > 160, `expected cylindrical Y-normal spread across horizontal thread, got [${minNy}, ${maxNy}]`);
  assert.ok(maxRough - minRough >= 40, `expected glossy crest vs matte groove roughness contrast, got [${minRough}, ${maxRough}]`);
  assert.ok(minAO < 210, `expected groove AO darkening across thread rows, got minAO=${minAO}`);
  // Needle-entry dimple at stitch penetration point x=64 should be darker in AO than thread crest at x=36
  const dimpleAO = bake.ao[glIdx(20, 62)];
  const crestAO = bake.ao[glIdx(36, 62)];
  assert.ok(dimpleAO < crestAO - 25, `expected needle-entry dimple AO (${dimpleAO}) darker than thread crest (${crestAO})`);

  // Directional GGX anisotropy must differ between horizontal (x=36,y=62) and vertical (x=62,y=64) threads
  const anisoH = [bake.anisotropy[glIdx(36, 62)], bake.anisotropy[glIdx(36, 62) + 1]];
  const anisoV = [bake.anisotropy[glIdx(62, 64)], bake.anisotropy[glIdx(62, 64) + 1]];
  const anisoDiff = Math.abs(anisoH[0] - anisoV[0]) + Math.abs(anisoH[1] - anisoV[1]);
  assert.ok(anisoDiff > 120, `expected orthogonal anisotropy directions between H ${anisoH} and V ${anisoV}`);

  // Vertical white thread overlapping horizontal red thread wins Z-buffer at intersection (x=62, y=62)
  const midWhite = bake.baseRgba[(62 * 128 + 62) * 4];
  const midWhiteG = bake.baseRgba[(62 * 128 + 62) * 4 + 1];
  assert.ok(midWhite > 230 && midWhiteG > 230, `white top stitch should sit over red fill at intersection, got RGB(${midWhite},${midWhiteG},...)`);
});

test('bakeStitchPBRFromDST bakes real Tajima .DST binary bytes into full PBR thread maps', () => {
  const plan = buildStitchPlan([{
    id: 'star', type: 'star', cx: 256, cy: 256, outerR: 150, innerR: 65, spikes: 5,
    fill: '#ff5500', stitch: {mode: 'tatami_satin', density: 4.2, angle: 45},
  }]);
  const dst = exportDST(plan, {label: 'PBR TEST'});
  const res = bakeStitchPBRFromDST(dst, {width: 192, height: 192});
  assert.equal(res.sourceKind, 'dst');
  assert.ok(res.renderedSegments > 200, `expected > 200 rendered DST stitches, got ${res.renderedSegments}`);
  let litPx = 0;
  for (let i = 0; i < res.maskAlpha.length; i++) if (res.maskAlpha[i] > 128) litPx++;
  assert.ok(litPx > 2500, `expected filled DST stitch pixels, got ${litPx}`);
});

test('recolorStitchBake preserves cylindrical thread shading under Solid and Swap Quick Recolour', () => {
  const dodgersSvg = readFileSync(new URL('../assets/logos-svg/mlb/los-angeles-dodgers/primary-2012-present.svg', import.meta.url), 'utf8');
  const bake = bakeStitchPBRForPatch({svgText: dodgersSvg, maxRes: 192, embroideryStyle: 'puff'});
  assert.equal(bake.sourceKind, 'svg');

  const solidGL = recolorStitchBake(bake, recolorPixels, {mode: 'solid', color: '#c9a227'});
  assert.ok(solidGL, 'solid recolor produces bottom-up RGBA buffer');
  assert.equal(solidGL.length, bake.albedoGL.length);

  // Verify recoloured gold stitches still have brightness variation (thread grooves & dimples intact, not flat)
  let minR = 255, maxR = 0, count = 0;
  for (let i = 0; i < bake.width * bake.height; i++) {
    const o = i * 4;
    if (solidGL[o + 3] > 200) {
      count++;
      if (solidGL[o] < minR) minR = solidGL[o];
      if (solidGL[o] > maxR) maxR = solidGL[o];
    }
  }
  assert.ok(count > 1000 && maxR - minR >= 45, `expected preserved thread shading in recoloured stitches, got R range [${minR}, ${maxR}] over ${count} px`);
});

test('computeStitchTexDims preserves cropped aspect ratio cleanly', () => {
  const wide = computeStitchTexDims(800, 400, {x0: 100, y0: 100, x1: 700, y1: 300}, 512);
  assert.equal(wide.width, 512);
  assert.ok(Math.abs(wide.height - 171) <= 2, `got ${wide.width}x${wide.height}`);
  const tall = computeStitchTexDims(400, 800, null, 512);
  assert.equal(tall.height, 512);
  assert.equal(tall.width, 256);
});

test('Tier 2 stitch-pbr module is wired in editor.html, landing.html, studio.mjs, and copied by build.mjs', () => {
  const buildSrc = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
  assert.ok(editor.includes("import('./vector/stitch-pbr.mjs')"), 'editor imports stitch-pbr.mjs');
  assert.ok(editor.includes('id="stitchDetailGroup"') && editor.includes('data-stitch-q="512"') && editor.includes('data-stitch-q="768"'), 'editor has Stitch Detail quality toggle');
  assert.ok(editor.includes('recolorStitchBake('), 'editor preserves Quick Recolour on stitch-baked textures');
  assert.ok(editor.includes('stitchPlan: meta?.stitchPlan || null'), 'editor accepts live stitchPlan from Embroidery Studio');
  assert.ok(studio.includes('stitchPlan: livePlan?.blocks?.length ? livePlan : null'), 'studio.mjs sends live stitchPlan on Apply to Cap');
  assert.ok(landing.includes("import('./vector/stitch-pbr.mjs')") && landing.includes('bakeHeroStitchPbr('), 'landing hero cap wires Tier 2 stitch PBR maps');
  assert.ok(existsSync(new URL('../src/vector/stitch-pbr.mjs', import.meta.url)), 'src/vector/stitch-pbr.mjs exists');
  assert.ok(buildSrc.includes("'./src/vector/'") && buildSrc.includes("'./dist/vector/'"), 'build.mjs copies src/vector/ into dist/vector/');
});
