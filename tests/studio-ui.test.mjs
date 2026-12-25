// node --test tests/*.test.mjs   (no dependencies)
// Verifies the Cap Studio dark workshop shell, on-demand rendering, Undo/Redo,
// wireframe overlay, universal stock fabric (no per-part PBR sliders), 9 quick colourways,
// recolourable Camo + real hat patterns, progressive disclosure, and 3D Viewer Settings parity.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const landing = readFileSync(new URL('../src/landing.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const viewer = readFileSync(new URL('../src/viewer.html', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../design/tokens.css', import.meta.url), 'utf8');

test('landing, editor, viewer, and design tokens lock DORFic x AWP Asiimov light studio theme and Cap Studio brand', () => {
  for (const [name, src] of [['landing', landing], ['editor', editor], ['viewer', viewer], ['tokens', tokens]]) {
    assert.match(src, /color-scheme:\s*light;/, `${name} locks color-scheme: light`);
    assert.ok(!src.includes('color-scheme:light dark'), `${name} does not fall back to light-dark`);
    assert.match(src, /#ff5500/i, `${name} uses Asiimov orange accent`);
  }
  assert.ok(landing.includes('Plus+Jakarta+Sans') && landing.includes('JetBrains+Mono'), 'landing loads Plus Jakarta Sans and JetBrains Mono');
  assert.ok(editor.includes('Plus+Jakarta+Sans') && editor.includes('JetBrains+Mono'), 'editor loads Plus Jakarta Sans and JetBrains Mono');
  assert.ok(landing.includes('startViewTransition') && landing.includes('zstack-transition') && landing.includes('id="exports"'), 'landing wires Z-stack View Transition to #exports');
  assert.ok(landing.includes('Cap Studio') && landing.includes('Engineer Your Crown'), 'landing has Cap Studio headline');
  assert.ok(landing.includes('orbital-ring') && landing.includes('orbitalDot'), 'landing has 360° orbital dial ring');
  assert.ok(editor.includes('value="#f4f6f9"'), 'default stage background is DORFic studio off-white');
  assert.ok(!editor.includes('Table lamp') && !landing.includes('Table lamp'), 'Table Lamp removed completely');
  assert.ok(!editor.includes('Strapback') && !landing.includes('Strapback'), 'Strapback renamed to Snapback everywhere');
});

test('editor and viewer use on-demand WebGL rendering instead of an always-spinning animation loop', () => {
  for (const [name, src] of [['editor', editor], ['viewer', viewer]]) {
    assert.ok(src.includes('function requestRender('), `${name} defines requestRender`);
    assert.ok(src.includes("controls.addEventListener('change', requestRender)"), `${name} renders on camera change`);
    assert.ok(!src.includes('renderer.setAnimationLoop('), `${name} does not burn GPU with setAnimationLoop`);
  }
});

test('editor includes Cap Studio shell, silhouette cards, icon part selector, 9 colourways, camo/hat patterns, and progressive disclosure', () => {
  for (const id of [
    'topbar', 'rail', 'hud', 'hudSpin', 'hudReset', 'hudFront', 'hudSide', 'hudBack', 'hudShot',
    'btnUndo', 'btnRedo', 'btnViewerSettings', 'viewerSettingsPop', 'turntableDial',
    'capStyleCards', 'capPresets', 'cwRow', 'pSwatches', 'patCats', 'camoControls', 'camoPalettes', 'camoCustomCol',
    'toggleUploadTex', 'uploadTexWrap', 'toggleCustomGlb', 'customGlbWrap',
    'lightRig', 'pExp', 'oExp', 'exPng', 'exGlb', 'exHtml', 'exTechPack', 'exAllDst',
  ]) {
    assert.ok(editor.includes(`id="${id}"`), `missing #${id}`);
  }
  // Removed clutter, wireframe jargon, & per-part PBR sliders
  for (const removed of ['id="pRough"', 'id="pMetal"', 'id="pFinishes"', 'id="pLabel"', 'id="addOpt"', 'data-pane="scene"', 'id="hudWire"', 'function applyWireframe(']) {
    assert.ok(!editor.includes(removed), `should have removed ${removed}`);
  }
  // 360° spin starts off by default until toggled on
  assert.ok(editor.includes('controls.autoRotate = false;'), 'OrbitControls autoRotate defaults to false');
  assert.ok(editor.includes('<input type="checkbox" id="auto">'), '#auto starts unchecked');
  assert.ok(editor.includes('id="pillSpin" type="button" aria-pressed="false"'), '#pillSpin starts off');
  assert.ok(editor.includes('id="hudSpin" title="Toggle 360° turntable (Space)" aria-pressed="false"'), '#hudSpin starts off');
  // 9 quick colourways
  for (const cw of ['varsity', 'offwhite_burgundy', 'olive_orange', 'vintage_navy', 'desert_teal', 'black_on_black', 'bred', 'twotone', 'white']) {
    assert.ok(editor.includes(`data-cw="${cw}"`), `missing colourway ${cw}`);
  }
  // Real hat patterns & recolourable camo
  for (const pat of ['camo-realtree', 'camo-military', 'camo-tiger', 'corduroy', 'denim', 'paisley', 'plaid']) {
    assert.ok(editor.includes(`'${pat}'`), `missing pattern ${pat}`);
  }
  assert.ok(editor.includes('const STOCK_FABRIC ='), 'defines universal stock fabric');
  assert.ok(editor.includes('function partIconSvg('), 'defines icon-based part selector');
  assert.ok(editor.includes('function doUndo(') && editor.includes('function doRedo('));
  assert.ok(editor.includes('const CAP_COLORWAYS ='));
  assert.ok(editor.includes('Logos: <a href="https://www.sportslogos.net/">SportsLogos.net</a>'), 'keeps SportsLogos.net credit');
});

test('studio lighting rigs, exposure, reset camera, and fullscreen are wired in exported viewer', () => {
  for (const rig of ['studio', 'contrast', 'soft', 'rim']) {
    assert.ok(editor.includes(`data-rig="${rig}"`), `editor has ${rig} rig button`);
    assert.match(viewer, new RegExp(`\\b${rig}:\\s*\\{`), `viewer defines ${rig} rig`);
  }
  assert.match(editor, /rig:\s*activeRig,\s*exposure:\s*\+\$\('pExp'\)\.value/);
  assert.match(editor, /if \(D\.rig\) applyRig\(D\.rig\)/);
  assert.match(viewer, /STUDIO_RIGS\[D\.rig\]/);
  assert.match(viewer, /renderer\.toneMappingExposure/);
  assert.ok(viewer.includes('id="reset"') && viewer.includes('id="fs"'), 'viewer has reset and fullscreen buttons');
});

test('ICM routing catalog, condensed display voice, 3D soft shadows, and 3D embroidery relief are wired across screens', () => {
  const agents = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8');
  const claude = readFileSync(new URL('../CLAUDE.md', import.meta.url), 'utf8');
  const ctx = readFileSync(new URL('../design/CONTEXT.md', import.meta.url), 'utf8');
  assert.ok(claude.trim().startsWith('@AGENTS.md'), 'CLAUDE.md points to @AGENTS.md');
  assert.ok(agents.includes('design/CONTEXT.md') && ctx.includes('PCFSoftShadowMap'), 'ICM L0 -> L1 routing intact');

  for (const [name, src] of [['landing', landing], ['editor', editor], ['viewer', viewer]]) {
    assert.ok(src.includes('PCFSoftShadowMap'), `${name} enables PCFSoftShadowMap self-shadowing`);
  }
  assert.ok(landing.includes('Barlow+Condensed') && editor.includes('Barlow+Condensed'), 'condensed display font loaded');
  assert.ok(editor.includes('function buildEmbroideryNormal('), 'editor computes 3D raised embroidery normal map');
  assert.ok(editor.includes('function buildStudioSoftboxEnv(') && landing.includes('function buildStudioSoftboxEnv('), 'studio and landing build photographic Studio Softbox PMREM environment');
  assert.ok(editor.includes('threadAniso') && editor.includes('anisotropyMap:t.threadAniso'), 'editor computes and binds per-pixel GGX silk thread anisotropyMap');
  assert.ok(editor.includes('new GTAOPass(') && editor.includes('id="pAo"'), 'editor wires real-time GTAO Crevice AO with Viewer Settings toggle');
  assert.ok(editor.includes('id="workflowBar"') && editor.includes('data-wf="export"'), 'editor has 4-step bottom workflow bar');
  assert.ok(editor.includes('data-code="1006"') && editor.includes('data-code="1800"'), 'editor has numeric mill fabric swatches');
});

