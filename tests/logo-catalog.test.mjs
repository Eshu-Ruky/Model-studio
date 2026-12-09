// node --test tests/*.test.mjs   (no dependencies)
// src/logo-catalog.mjs turns the seed tables into the catalog the editor loads.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {buildCatalog, defaultSlot} from '../src/logo-catalog.mjs';

const root = new URL('../', import.meta.url);
const seed = n => JSON.parse(readFileSync(new URL(`data/seed/${n}.json`, root), 'utf8'));
const real = buildCatalog({leagues: seed('leagues'), teams: seed('teams'), logos: seed('logos')});

test('team logos default to the front, patches, anniversary and event logos to the side', () => {
  for (const type of ['primary', 'alternate', 'wordmark', 'cap']) assert.equal(defaultSlot({type, placement: null}), 'front', type);
  for (const type of ['patch', 'anniversary', 'event']) assert.equal(defaultSlot({type, placement: null}), 'side', type);
  assert.equal(defaultSlot({type: 'jersey', placement: null}), null);
});

test('logos.placement (migration 008) wins over the default', () => {
  assert.equal(defaultSlot({type: 'primary', placement: 'side'}), 'side');
  assert.equal(defaultSlot({type: 'anniversary', placement: 'front'}), 'front');
});

test('every catalog logo points at an image file in the repo and a team in the catalog', () => {
  const teams = new Set(real.teams.map(t => t.id));
  for (const l of real.logos){
    assert.ok(teams.has(l.team), `logo ${l.id} team`);
    assert.match(l.src, /^assets\/logos\/[a-z]+\/[a-z0-9-]+\/[^/]+$/);
    assert.ok(existsSync(new URL(l.src, root)), l.src);
  }
});

test('every team in the catalog belongs to a franchise that is also in it', () => {
  const ids = new Set(real.teams.map(t => t.id));
  for (const t of real.teams) assert.ok(ids.has(t.franchise), `${t.slug} franchise`);
  assert.ok(real.leagues.every(l => real.teams.some(t => t.league === l.abbr)));
});
