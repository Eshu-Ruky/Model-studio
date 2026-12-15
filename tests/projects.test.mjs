// node --test tests/projects.test.mjs
// Runs the pure <my-projects> block of src/editor.html in Node and verifies Split-View Patch Studio + My Projects wiring.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const match = editor.match(/\/\/ <my-projects>[\s\S]*?\/\/ <\/my-projects>/);
assert.ok(match, 'src/editor.html must define <my-projects> pure block');
const ctx = vm.createContext({});
vm.runInContext(match[0], ctx);
const {makeProjectRecord, upsertProject, duplicateProject, renameProject, deleteProject} = ctx;

test('makeProjectRecord sanitizes name, style, and thumbnail', () => {
  const a = makeProjectRecord({id: 'p1', name: '  Yankees Varsity  ', style: 'fitted', thumb: 'data:image/png;base64,AAA', state: {rig: 'studio'}, now: 1000});
  assert.equal(a.id, 'p1');
  assert.equal(a.name, 'Yankees Varsity');
  assert.equal(a.style, 'fitted');
  assert.equal(a.thumb, 'data:image/png;base64,AAA');
  assert.equal(a.updatedAt, 1000);

  const b = makeProjectRecord({name: '   ', style: 'cap', thumb: 'javascript:alert(1)', now: 2000});
  assert.equal(b.name, 'Snapback Cap');
  assert.equal(b.style, 'cap');
  assert.equal(b.thumb, null);
});

test('upsertProject, duplicateProject, renameProject, and deleteProject manage project list cleanly', () => {
  const p1 = makeProjectRecord({id: 'p1', name: 'Varsity 59FIFTY', style: 'fitted', state: {mats: [{name: 'crown', color: '#162238'}]}, now: 1000});
  const p2 = makeProjectRecord({id: 'p2', name: 'Camo Snapback', style: 'cap', state: {mats: []}, now: 2000});
  let list = upsertProject([], p1);
  list = upsertProject(list, p2);
  assert.deepEqual(list.map(p => p.id), ['p2', 'p1'], 'sorted newest first');

  const dup = duplicateProject(list, 'p1', 'p3', 3000);
  assert.ok(dup.copy);
  assert.equal(dup.copy.name, 'Varsity 59FIFTY (Copy)');
  assert.equal(JSON.stringify(dup.copy.state), JSON.stringify(p1.state));
  assert.notEqual(dup.copy.state, p1.state, 'state is deep-cloned');
  list = dup.list;
  assert.deepEqual(list.map(p => p.id), ['p3', 'p2', 'p1']);

  list = renameProject(list, 'p1', 'Midnight Fitted', 4000);
  assert.equal(list[0].id, 'p1');
  assert.equal(list[0].name, 'Midnight Fitted');

  list = deleteProject(list, 'p2');
  assert.deepEqual(list.map(p => p.id), ['p1', 'p3']);
});

test('editor wires split-view Patch Studio, Thread Workbench, and My Projects storage + UI', () => {
  for (const id of [
    'patchPreviewBar', 'psCur', 'psApply', 'psDirectGrid', 'psLeagueSel', 'psTeamSel', 'psCommemChip', 'psUploadPatch',
    'psThreadBench', 'tbStitchSpec', 'tbRegions', 'tbSpools',
    'projectsOverlay', 'projCount', 'projSaveForm', 'projNameInput', 'btnSaveProject', 'projFilterTabs', 'projSearch', 'projSort', 'projGrid', 'projEmpty', 'btnQuickSave',
  ]) {
    assert.ok(editor.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(editor.includes('data-pslot="front"') && editor.includes('data-pslot="side"') && editor.includes('data-pslot="back"'));
  assert.ok(editor.includes('const THREAD_SPOOLS ='));
  assert.ok(editor.includes('const ProjectStore ='));
  assert.ok(editor.includes('function captureThumbnail('));
  assert.ok(editor.includes('function applyProjectSnapshot('));
});

