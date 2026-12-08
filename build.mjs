// Inlines the viewer template into the editor: node build.mjs -> dist/index.html
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
const viewer = readFileSync(new URL('./src/viewer.html', import.meta.url), 'utf8');
const editor = readFileSync(new URL('./src/editor.html', import.meta.url), 'utf8');
const lit = JSON.stringify(viewer).replace(/</g, '\\u003c');
mkdirSync(new URL('./dist/', import.meta.url), {recursive: true});
writeFileSync(new URL('./dist/index.html', import.meta.url), editor.replace('"__VIEWER_TEMPLATE__"', () => lit));
console.log('built dist/index.html');
