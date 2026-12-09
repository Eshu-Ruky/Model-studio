// Inlines the viewer template into the editor: node build.mjs -> dist/index.html
import {readFileSync, writeFileSync, mkdirSync, cpSync, existsSync} from 'node:fs';
const viewer = readFileSync(new URL('./src/viewer.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('./src/editor.html', import.meta.url), 'utf8');
for (const [name, src, token] of [['editor', editor, '"__VIEWER_TEMPLATE__"'], ['viewer', viewer, '__TITLE__'], ['viewer', viewer, '__DATA__']])
  if (!src.includes(token)) throw new Error(`build: ${name} template is missing ${token}`);
const lit = JSON.stringify(viewer).replace(/</g, '\\u003c');
mkdirSync(new URL('./dist/', import.meta.url), {recursive: true});
writeFileSync(new URL('./dist/index.html', import.meta.url), editor.replace('"__VIEWER_TEMPLATE__"', () => lit));
if (existsSync(new URL('./models/', import.meta.url))) cpSync(new URL('./models/', import.meta.url), new URL('./dist/models/', import.meta.url), {recursive: true});
if (existsSync(new URL('./assets/logos/', import.meta.url))) cpSync(new URL('./assets/logos/', import.meta.url), new URL('./dist/assets/logos/', import.meta.url), {recursive: true});
console.log('built dist/index.html');
