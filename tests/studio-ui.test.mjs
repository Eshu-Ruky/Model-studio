// node --test tests/*.test.mjs   (no dependencies)
// Verifies the Meshy-inspired always-on dark studio shell, on-demand rendering, Undo/Redo,
// wireframe overlay, PBR finish presets, quick swatches, and lighting rig export/import parity.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const viewer = readFileSync(new URL('../src/viewer.html', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../design/tokens.css', import.meta.url), 'utf8');

test('editor, viewer, and design tokens lock always-on dark mode by default', () => {
  for (const [name, src] of [['editor', editor], ['viewer', viewer], ['tokens', tokens]]) {
    assert.match(src, /color-scheme:\s*dark;/, `${name} locks color-scheme: dark`);
    assert.ok(!src.includes('color-scheme:light dark'), `${name} does not fall back to light-dark`);
  }
  assert.ok(editor.includes('value="#0d0f14"'), 'default stage background is obsidian dark');
});

test('editor and viewer use on-demand WebGL rendering instead of an always-spinning animation loop', () => {
  for (const [name, src] of [['editor', editor], ['viewer', viewer]]) {
    assert.ok(src.includes('function requestRender('), `${name} defines requestRender`);
    assert.ok(src.includes("controls.addEventListener('change', requestRender)"), `${name} renders on camera change`);
    assert.ok(!src.includes('renderer.setAnimationLoop('), `${name} does not burn GPU with setAnimationLoop`);
  }
});

test('editor includes studio workstation shell, Undo/Redo, wireframe, swatches, PBR finishes, and cap colourways', () => {
  for (const id of [
    'topbar', 'rail', 'hud', 'hudSpin', 'hudWire', 'hudReset', 'hudFront', 'hudSide', 'hudBack', 'hudShot',
    'btnUndo', 'btnRedo', 'capPresets', 'cwRow', 'pSwatches', 'pFinishes', 'lightRig', 'pExp', 'oExp',
  ]) {
    assert.ok(editor.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(editor.includes('function doUndo(') && editor.includes('function doRedo('));
  assert.ok(editor.includes('function applyWireframe('));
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
