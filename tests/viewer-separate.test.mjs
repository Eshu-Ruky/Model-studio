// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure <viewer-parts> block of src/viewer.html in Node: visitor-facing "Colour panels separately" toggle.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const viewer = readFileSync(new URL('../src/viewer.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const code = viewer.match(/\/\/ <viewer-parts>[^\n]*\n([\s\S]*?)\/\/ <\/viewer-parts>/)[1];
const {prettyMatName, hasGroupedParts, resolveViewerRows} =
  new Function(code + '\nreturn {prettyMatName, hasGroupedParts, resolveViewerRows};')();

const OPTS = [
  {name: 'Black', color: '#141518', rough: 0.9, metal: 0, tex: null, repeat: 1},
  {name: 'Cream', color: '#ebe6dc', rough: 0.9, metal: 0, tex: null, repeat: 1},
];

test('prettyMatName formats snake_case, kebab-case, and camelCase material names', () => {
  assert.equal(prettyMatName('crown_panel_1'), 'Crown panel 1');
  assert.equal(prettyMatName('brim-edge'), 'Brim edge');
  assert.equal(prettyMatName('frontPanel'), 'Front Panel');
  assert.equal(prettyMatName(''), 'Part');
});

test('hasGroupedParts only returns true when a part with options spans multiple materials', () => {
  assert.equal(hasGroupedParts([]), false);
  assert.equal(hasGroupedParts([{mat: 'button', mats: ['button'], label: 'Button', options: OPTS}]), false);
  assert.equal(hasGroupedParts([{mat: 'crown_panel_1', mats: ['crown_panel_1', 'crown_panel_2'], label: 'Crown', options: []}]), false);
  assert.equal(hasGroupedParts([{mat: 'crown_panel_1', mats: ['crown_panel_1', 'crown_panel_2'], label: 'Crown', options: OPTS}]), true);
});

test('resolveViewerRows keeps grouped parts collapsed when separate=false and expands them when separate=true', () => {
  const parts = [
    {
      mat: 'crown_panel_1',
      mats: ['crown_panel_1', 'crown_panel_2', 'crown_stitching'],
      label: 'Crown',
      options: OPTS,
      members: [
        {mat: 'crown_panel_1', label: 'Front Panel'},
        {mat: 'crown_panel_2', label: 'Left Panel'},
        {mat: 'crown_stitching', label: 'Crown Stitching'},
      ],
    },
    {mat: 'button', mats: ['button'], label: 'Button', options: OPTS},
  ];

  const grouped = resolveViewerRows(parts, false);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].label, 'Crown');
  assert.deepEqual(grouped[0].mats, ['crown_panel_1', 'crown_panel_2', 'crown_stitching']);
  assert.equal(grouped[0].grouped, true);
  assert.equal(grouped[1].label, 'Button');
  assert.equal(grouped[1].grouped, false);

  const separate = resolveViewerRows(parts, true);
  assert.equal(separate.length, 4);
  assert.deepEqual(separate.map(r => r.label), ['Front Panel', 'Left Panel', 'Crown Stitching', 'Button']);
  assert.deepEqual(separate.map(r => r.mats), [['crown_panel_1'], ['crown_panel_2'], ['crown_stitching'], ['button']]);
  assert.ok(separate.every(r => r.options === OPTS && r.grouped === false));
});

test('resolveViewerRows falls back to prettified material names when members metadata is absent', () => {
  const legacyParts = [
    {mat: 'brim', mats: ['brim', 'brim_edge'], label: 'Brim', options: OPTS},
  ];
  const separate = resolveViewerRows(legacyParts, true);
  assert.deepEqual(separate.map(r => r.label), ['Brim', 'Brim edge']);
  assert.deepEqual(separate.map(r => r.mats), [['brim'], ['brim_edge']]);
});

test('viewer and editor wire the separate-panels toggle and member metadata', () => {
  assert.ok(viewer.includes("cb.id = 'sepToggle'"), 'viewer creates #sepToggle');
  assert.ok(viewer.includes('Colour panels separately'), 'viewer shows Colour panels separately label');
  assert.ok(editor.includes('members:p.members.map(m => ({mat:m.mat.name, label:m.label}))'), 'editor exports member labels');
});
