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
const landing = readFileSync(p('dist/index.html'), 'utf8');
const html = readFileSync(p('dist/studio.html'), 'utf8');

test('a rebuild removes stale files from dist/', () => {
  writeFileSync(p('dist/stale-from-earlier-build.txt'), 'old');
  execFileSync(process.execPath, [new URL('build.mjs', root).pathname], {cwd: root.pathname});
  assert.equal(existsSync(p('dist/stale-from-earlier-build.txt')), false);
  assert.ok(existsSync(p('dist/index.html')));
  assert.ok(existsSync(p('dist/studio.html')));
});

test('landing page links to studio, redirects example hashes, and keeps SportsLogos credit', () => {
  assert.ok(landing.includes('href="studio.html#fitted"'));
  assert.ok(landing.includes('href="studio.html#cap"'));
  assert.ok(landing.includes("location.replace('studio.html' + location.hash)"));
  assert.ok(landing.includes('Logos: <a href="https://www.sportslogos.net/">SportsLogos.net</a>'));
});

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
  for (const [name, src] of [['landing', landing], ['studio', html]]) {
    [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].forEach((m, i) => {
      const f = join(dir, `${name}-${i}.mjs`); writeFileSync(f, m[1]);
      execFileSync(process.execPath, ['--check', f]);
    });
  }
});

test('models are copied into dist', () => {
  for (const f of ['cap-strapback.glb', '59fifty/cap-fitted.glb']) assert.equal(statSync(p('dist/models/' + f)).size, statSync(p('models/' + f)).size);
});

test('icon files are copied next to the pages and linked from their heads', () => {
  for (const [name, src] of [['landing', landing], ['studio', html]]) {
    const head = src.slice(0, src.indexOf('</head>'));
    for (const tag of [
      '<link rel="icon" href="favicon.ico" sizes="32x32">',
      '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
      '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
      '<link rel="manifest" href="site.webmanifest">',
      '<meta name="theme-color" content="#2f5bff">',
    ]) assert.ok(head.includes(tag), `${name}: ${tag}`);
  }
  for (const f of [
    'apple-touch-icon.png', 'favicon-16x16.png', 'favicon-32x32.png', 'favicon.ico', 'favicon.svg',
    'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'site.webmanifest',
  ]) assert.equal(statSync(p('dist/' + f)).size, statSync(p('src/icons/' + f)).size);
  const manifest = JSON.parse(readFileSync(p('dist/site.webmanifest'), 'utf8'));
  assert.deepEqual(manifest.icons, [
    {src: 'icon-192.png', sizes: '192x192', type: 'image/png'},
    {src: 'icon-512.png', sizes: '512x512', type: 'image/png'},
    {src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
  ]);
  for (const name of ['icon.svg', 'icon-maskable.svg']) {
    assert.equal(existsSync(p('dist/' + name)), false);
    assert.equal(statSync(p('src/icons/' + name)).isFile(), true);
  }
});

test('every model referenced by an example exists', () => {
  for (const m of html.matchAll(/url:'(models\/[^']+)'/g)) assert.ok(existsSync(p('dist/' + m[1])), m[1]);
});

test('landing 360 showcase manifest is valid, copied into dist, and wired in landing.html', () => {
  assert.ok(existsSync(p('dist/data/showcase.json')), 'dist/data/showcase.json missing');
  const cfg = JSON.parse(readFileSync(p('dist/data/showcase.json'), 'utf8'));
  assert.ok(Array.isArray(cfg.designs) && cfg.designs.length >= 4, 'expected at least 4 showcase designs');
  for (const d of cfg.designs) {
    assert.ok(d.id && d.title && d.model, `invalid showcase entry ${JSON.stringify(d)}`);
    assert.ok(existsSync(p('dist/' + d.model)), `missing showcase model ${d.model}`);
    if (d.frontLogo) assert.ok(existsSync(p('dist/' + d.frontLogo)), `missing showcase frontLogo ${d.frontLogo}`);
    if (d.sidePatch) assert.ok(existsSync(p('dist/' + d.sidePatch)), `missing showcase sidePatch ${d.sidePatch}`);
  }
  assert.ok(landing.includes('id="heroPrevBtn"') && landing.includes('id="heroNextBtn"') && landing.includes('id="heroAutoBtn"'));
  assert.ok(landing.includes("fetch('data/showcase.json')"));
  assert.equal(readFileSync(p('dist/CNAME'), 'utf8').trim(), 'voidhats.com', 'dist/CNAME matches custom domain');
  assert.ok(existsSync(p('dist/vector/stitch-pbr.mjs')), 'dist/vector/stitch-pbr.mjs copied by build.mjs');
});
