// node --test tests/*.test.mjs   (no dependencies)
// A replaced texture must keep the UV set (three r152+: Texture.channel) of the part's own texture. The cap uses its second UV set (texCoord 1).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

function loadApplyLook(file) {
  const src = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const fn = src.match(/\nfunction applyLook\(m, L\)\{\n[\s\S]*?\n\}/)[0];
  const THREE = {Color: class {}};
  return new Function('THREE', 'makeTex', 'tex', `${fn}\nreturn applyLook;`)(THREE, () => ({channel: 0}), () => ({channel: 0}));
}
const modelTex = () => ({channel: 1});

for (const file of ['src/editor.html', 'src/viewer.html']) {
  test(`${file}: a new texture keeps the original texture's UV set`, () => {
    const applyLook = loadApplyLook(file);
    const m = {color: {set() {}}, userData: {}, map: modelTex()};
    applyLook(m, {color: '#fff', rough: 0.5, metal: 0, tex: 'data:image/png;base64,AAAA', repeat: 1});
    assert.equal(m.map.channel, 1);
  });

  test(`${file}: it still does after a look with no texture in between`, () => {
    const applyLook = loadApplyLook(file);
    const m = {color: {set() {}}, userData: {}, map: modelTex()};
    applyLook(m, {color: '#fff', rough: 0.5, metal: 0, tex: null});
    assert.equal(m.map, null);
    applyLook(m, {color: '#fff', rough: 0.5, metal: 0, tex: 'data:image/png;base64,AAAA', repeat: 1});
    assert.equal(m.map.channel, 1);
  });

  test(`${file}: a part whose texture uses the first UV set stays on it`, () => {
    const applyLook = loadApplyLook(file);
    const m = {color: {set() {}}, userData: {}, map: {channel: 0}};
    applyLook(m, {color: '#fff', rough: 0.5, metal: 0, tex: 'data:image/png;base64,AAAA', repeat: 1});
    assert.equal(m.map.channel, 0);
  });
}
