import {afterEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {sewArtwork} from '../src/vector/sew.mjs';

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const answer = (status, body) => { globalThis.fetch = async (url, opts) => { answer.asked = {url, body: JSON.parse(opts.body)}; return new Response(JSON.stringify(body), {status}); }; };
const stats = {width_mm: 70, height_mm: 42.2, stitches: 5329};

test('a patch is sewn by Ink/Stitch at the size asked for, in the format asked for', async () => {
  answer(200, {files: {pes: btoa('#PES')}, stats});
  const got = await sewArtwork('data:image/png;base64,AA', 'pes', 70, {api: 'https://x'});
  assert.equal(await got.file.text(), '#PES');
  assert.deepEqual([got.widthMm, got.heightMm, got.stitches], [70, 42.2, 5329]);
  assert.equal(answer.asked.url, 'https://x/api/render');
  assert.deepEqual(answer.asked.body, {png_data_url: 'data:image/png;base64,AA', style: 'flat', width_mm: 70, height_mm: 70, formats: ['pes'], preview: false});
});

test('no patch is taller than the API takes', async () => {
  answer(200, {files: {dst: btoa('x')}, stats});
  await sewArtwork('data:,', 'dst', 120, {api: ''});
  assert.equal(answer.asked.body.height_mm, 90);
});

test('without a file the person gets the reason, never other stitches', async () => {
  answer(422, {detail: 'There is nothing to sew in this artwork.'});
  await assert.rejects(sewArtwork('data:,', 'dst', 70), /nothing to sew/);
  answer(200, {files: {}, stats});
  await assert.rejects(sewArtwork('data:,', 'dst', 70), /answered 200/);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(sewArtwork('data:,', 'dst', 70), /could not be reached/);
});
