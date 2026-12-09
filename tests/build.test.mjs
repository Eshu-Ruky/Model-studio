// node --test tests/*.test.mjs   (no dependencies)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, statSync, existsSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const root = new URL('../', import.meta.url);
const p = rel => new URL(rel, root);
execFileSync(process.execPath, [new URL('build.mjs', root).pathname], {cwd: root.pathname});
const html = readFileSync(p('dist/index.html'), 'utf8');

test('build output has no unresolved placeholders', () => {
  assert.ok(!html.includes('"__VIEWER_TEMPLATE__"'));
  assert.match(html, /const VIEWER = "/);
});

test('embedded viewer template is valid JSON and keeps its slots', () => {
  const lit = html.match(/const VIEWER = ("(?:[^"\\]|\\.)*");/)[1];
  const viewer = JSON.parse(lit);
  assert.ok(viewer.includes('__TITLE__') && viewer.includes('__DATA__'));
  assert.ok(!lit.includes('</script'), 'viewer literal must not contain a raw </script>');
});

test('inline module scripts parse', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cap-'));
  [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].forEach((m, i) => {
    const f = join(dir, `s${i}.mjs`); writeFileSync(f, m[1]);
    execFileSync(process.execPath, ['--check', f]);
  });
});

test('models are copied into dist', () => {
  for (const f of ['cap-strapback.glb']) assert.equal(statSync(p('dist/models/' + f)).size, statSync(p('models/' + f)).size);
});

test('every model referenced by an example exists', () => {
  for (const m of html.matchAll(/url:'(models\/[^']+)'/g)) assert.ok(existsSync(p('dist/' + m[1])), m[1]);
});
