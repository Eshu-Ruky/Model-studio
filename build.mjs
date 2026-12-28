// Builds dist/index.html (landing page) and dist/studio.html (editor with inlined viewer template)
import {readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync, readdirSync} from 'node:fs';
const landing = readFileSync(new URL('./src/landing.html', import.meta.url), 'utf8');
const viewer = readFileSync(new URL('./src/viewer.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('./src/editor.html', import.meta.url), 'utf8');
for (const [name, src, token] of [['editor', editor, '"__VIEWER_TEMPLATE__"'], ['viewer', viewer, '__TITLE__'], ['viewer', viewer, '__DATA__']])
  if (!src.includes(token)) throw new Error(`build: ${name} template is missing ${token}`);
const icons = ['apple-touch-icon.png', 'favicon-16x16.png', 'favicon-32x32.png', 'favicon.ico', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'site.webmanifest'];
for (const name of icons)
  if (!existsSync(new URL(`./src/icons/${name}`, import.meta.url))) throw new Error(`build: missing src/icons/${name}`);
const lit = JSON.stringify(viewer).replace(/</g, '\\u003c');
rmSync(new URL('./dist/', import.meta.url), {recursive: true, force: true}); // start clean so stale files from an earlier build do not survive
mkdirSync(new URL('./dist/', import.meta.url), {recursive: true});
writeFileSync(new URL('./dist/index.html', import.meta.url), landing);
writeFileSync(new URL('./dist/studio.html', import.meta.url), editor.replace('"__VIEWER_TEMPLATE__"', () => lit));
if (existsSync(new URL('./models/', import.meta.url))) cpSync(new URL('./models/', import.meta.url), new URL('./dist/models/', import.meta.url), {recursive: true});
if (existsSync(new URL('./assets/logos/', import.meta.url))) cpSync(new URL('./assets/logos/', import.meta.url), new URL('./dist/assets/logos/', import.meta.url), {recursive: true});
const svgSet = new Set();
const svgRootUrl = new URL('./assets/logos-svg/', import.meta.url);
if (existsSync(svgRootUrl)){
  cpSync(svgRootUrl, new URL('./dist/assets/logos-svg/', import.meta.url), {recursive: true});
  const walkSvg = (dirUrl, prefix) => {
    for (const ent of readdirSync(dirUrl, {withFileTypes: true})){
      if (ent.isDirectory()) walkSvg(new URL(`./${ent.name}/`, dirUrl), `${prefix}${ent.name}/`);
      else if (ent.name.endsWith('.svg')) svgSet.add(`assets/logos-svg/${prefix}${ent.name}`);
    }
  };
  walkSvg(svgRootUrl, '');
}
if (existsSync(new URL('./src/vector/', import.meta.url))) cpSync(new URL('./src/vector/', import.meta.url), new URL('./dist/vector/', import.meta.url), {recursive: true});
// logo catalog for the editor's Logos & patches section, built from the seed tables (no image is touched)
const seed = name => new URL(`./data/seed/${name}.json`, import.meta.url);
if (existsSync(seed('logos'))){
  const {buildCatalog} = await import('./src/logo-catalog.mjs');
  const catalog = buildCatalog({...Object.fromEntries(['leagues', 'teams', 'logos'].map(n => [n, JSON.parse(readFileSync(seed(n), 'utf8'))])), svgSet});
  mkdirSync(new URL('./dist/data/', import.meta.url), {recursive: true});
  writeFileSync(new URL('./dist/data/logo-catalog.json', import.meta.url), JSON.stringify(catalog));
}
if (existsSync(new URL('./data/showcase.json', import.meta.url))){
  mkdirSync(new URL('./dist/data/', import.meta.url), {recursive: true});
  cpSync(new URL('./data/showcase.json', import.meta.url), new URL('./dist/data/showcase.json', import.meta.url));
}
for (const name of icons) cpSync(new URL(`./src/icons/${name}`, import.meta.url), new URL(`./dist/${name}`, import.meta.url));
writeFileSync(new URL('./dist/CNAME', import.meta.url), 'voidhats.com\n');
console.log('built dist/index.html and dist/studio.html');
