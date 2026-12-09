// node --test tests/*.test.mjs   (no dependencies)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const run = readFileSync(new URL('../tools/cap-repair/run.sh', import.meta.url), 'utf8');

test('cap-repair does not re-compress the model in its last step', () => {
  const steps = run.split('\n').filter(l => l.trim() && !l.startsWith('#'));
  assert.ok(!steps.some(l => /\bencode\b|draco/i.test(l.replace(/#.*$/, ''))), 'no Draco encode step');
  assert.match(steps.at(-2), /^cp \$W\/09\.glb \.\.\/\.\.\/models\/cap-strapback\.glb\b/);
  execFileSync('bash', ['-n', new URL('../tools/cap-repair/run.sh', import.meta.url).pathname]);
});
