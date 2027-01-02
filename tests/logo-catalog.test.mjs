// node --test tests/*.test.mjs   (no dependencies)
// src/logo-catalog.mjs turns the seed tables into the catalog the editor loads.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {buildCatalog, defaultSlot, kindOf, parseSourceUrl, sidecarSvgPath} from '../src/logo-catalog.mjs';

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

const url = (team, year, cat) => `https://www.sportslogos.net/logos/view/123/${team}-Logo/${year}/${cat}`;

test('the SportsLogos category in source_url refines logos.type', () => {
  assert.equal(kindOf({type: 'cap', source_url: url('Los-Angeles-Angels', 2022, 'Cap-Logo')}), 'cap');
  assert.equal(kindOf({type: 'cap', source_url: url('Los-Angeles-Angels', 2022, 'Cap-')}), 'cap-photo');
  assert.equal(kindOf({type: 'event', source_url: url('New-York-Yankees', 2009, 'Champion-Logo')}), 'champion');
  assert.equal(kindOf({type: 'alternate', source_url: url('Anaheim-Angels', 1999, 'Batting-Practice-Logo')}), 'batting-practice');
  assert.equal(kindOf({type: 'patch', source_url: url('California-Angels', 1992, 'Memorial-Logo')}), 'memorial');
  assert.equal(kindOf({type: 'anniversary', source_url: null}), 'anniversary', 'no URL: falls back to type');
  assert.deepEqual(parseSourceUrl(url('St-Louis-Hawks', 1956, 'Primary-Logo')), {team: 'St. Louis Hawks', year: 1956, category: 'Primary-Logo'});
});

test('full-cap pictures are not offered as logos', () => {
  assert.equal(defaultSlot({type: 'cap', placement: null, source_url: url('X', 2000, 'Cap-')}), null);
  assert.ok(real.logos.every(l => l.kind !== 'cap-photo'));
  assert.ok(real.hidden['cap-photo'] > 0);
});

test('every catalog logo has a known kind whose default slot matches, unless logos.placement set one', () => {
  for (const l of real.logos){
    assert.ok(real.kinds[l.kind], `${l.id} kind ${l.kind}`);
    assert.ok(['front', 'side'].includes(l.slot));
  }
  const side = new Set(Object.entries(real.kinds).filter(([, k]) => k.slot === 'side').map(([id]) => id));
  assert.deepEqual([...side].sort(), ['anniversary', 'champion', 'event', 'memorial']);
});

test('a row with no season_start takes its team name and year from source_url, using the league\'s URL-year offset', () => {
  const leagues = [{id: 4, name: 'National Basketball Association', abbreviation: 'NBA'}];
  const teams = [{id: 90, league_id: 4, name: 'Kings', city: 'Sacramento', active_from: 1985, active_to: null, current_team_id: null, slug: 'sacramento-kings'},
                 {id: 91, league_id: 4, name: 'Royals', city: 'Rochester', active_from: 1945, active_to: 1984, current_team_id: 90, slug: 'rochester-royals'}];
  const row = (id, team_id, type, s, e, u) => ({id, team_id, type, season_start: s, season_end: e, image_path: `assets/logos/nba/x/${id}.png`, source_url: u, placement: null});
  const c = buildCatalog({leagues, teams, logos: [
    row(1, 90, 'primary', 1985, 1993, url('Sacramento-Kings', 1986, 'Primary-Logo')), // NBA URLs name the season's end year
    row(2, 91, 'alternate', null, 1984, url('Cincinnati-Royals', 1958, 'Primary-Logo')),
  ]});
  const fixed = c.logos.find(l => l.id === 2);
  assert.deepEqual({kind: fixed.kind, from: fixed.from, to: fixed.to, as: fixed.as, open: fixed.open},
    {kind: 'primary', from: 1957, to: null, as: 'Cincinnati Royals', open: true});
});

test('the real seeds: historical NBA names have proper team rows and no row starts before its team\'s active_from', () => {
  const teams = new Map(seed('teams').map(t => [t.id, t]));
  const logos = seed('logos');
  assert.equal(logos.filter(l => l.season_start == null).length, 0, 'no logos missing season_start');
  for (const slug of [
    'milwaukee-hawks', 'st-louis-hawks', 'san-diego-clippers', 'cincinnati-royals',
    'kansas-city-omaha-kings', 'kansas-city-kings', 'chicago-zephyrs',
    'baltimore-bullets', 'capital-bullets', 'washington-bullets',
  ]) {
    assert.ok(real.teams.some(t => t.slug === slug), `missing team ${slug}`);
  }
  const beforeStart = logos.filter(l => {
    const t = teams.get(l.team_id);
    return t?.active_from != null && l.season_start < t.active_from;
  });
  assert.equal(beforeStart.length, 0, `rows before team active_from: ${beforeStart.map(l => l.id)}`);
});

test('sidecarSvgPath maps raster assets to assets/logos-svg and buildCatalog attaches l.svg without changing l.src', () => {
  assert.equal(
    sidecarSvgPath('assets/logos/nhl/anaheim-ducks/primary-2024-present.png'),
    'assets/logos-svg/nhl/anaheim-ducks/primary-2024-present.svg',
  );
  assert.equal(sidecarSvgPath('assets/other/foo.png'), null);

  const svgSet = new Set();
  const walkSvg = (dirUrl, rel) => {
    if (!existsSync(dirUrl)) return;
    for (const ent of readdirSync(dirUrl, {withFileTypes: true})) {
      const nextRel = `${rel}/${ent.name}`;
      if (ent.isDirectory()) walkSvg(new URL(`${ent.name}/`, dirUrl), nextRel);
      else if (ent.name.endsWith('.svg')) svgSet.add(nextRel);
    }
  };
  walkSvg(new URL('assets/logos-svg/', root), 'assets/logos-svg');
  assert.ok(svgSet.size >= 180, `expected >= 180 sidecar SVGs, found ${svgSet.size}`);
  assert.ok(![...svgSet].some(p => p.startsWith('assets/logos-svg/nfl/')), 'NFL logos must remain excluded');

  const withSvg = buildCatalog({leagues: seed('leagues'), teams: seed('teams'), logos: seed('logos'), svgSet});
  const attached = withSvg.logos.filter(l => l.svg);
  assert.ok(attached.length >= 180, `expected >= 180 catalog entries with l.svg, got ${attached.length}`);
  for (const l of attached) {
    assert.match(l.src, /^assets\/logos\//, 'original lossless raster src must remain untouched');
    assert.match(l.svg, /^assets\/logos-svg\/.+\.svg$/);
    assert.ok(existsSync(new URL(l.svg, root)), l.svg);
  }
});

test('WWE league and patches are exposed in the catalog while NFL remains excluded', () => {
  assert.ok(real.leagues.some(l => l.abbr === 'WWE'), 'WWE league present');
  assert.ok(!real.leagues.some(l => l.abbr === 'NFL'), 'NFL remains excluded');
  const wweTeams = real.teams.filter(t => t.league === 'WWE');
  assert.deepEqual(wweTeams.map(t => t.slug).sort(), ['hardy-boyz', 'penta', 'rob-van-dam', 'wwe-summerslam']);
  const wweTeamIds = new Set(wweTeams.map(t => t.id));
  const wweLogos = real.logos.filter(l => wweTeamIds.has(l.team));
  assert.equal(wweLogos.length, 5);
  assert.deepEqual(
    wweLogos.map(l => l.src).sort(),
    [
      'assets/logos/wwe/hardy-boyz/primary-1998-present.png',
      'assets/logos/wwe/penta/alternate-2025-present.png',
      'assets/logos/wwe/penta/primary-2025-present.png',
      'assets/logos/wwe/rob-van-dam/primary-1996-present.png',
      'assets/logos/wwe/wwe-summerslam/event-2000-2000.png',
    ],
  );
  const hardyFront = wweLogos.find(l => l.src === 'assets/logos/wwe/hardy-boyz/primary-1998-present.png');
  assert.ok(hardyFront, 'Hardy Boyz V1 primary front logo present');
  assert.equal(hardyFront.slot, 'front', 'Hardy Boyz V1 logo defaults to front slot');
  const pentaSide = wweLogos.find(l => l.src === 'assets/logos/wwe/penta/alternate-2025-present.png');
  assert.ok(pentaSide, 'Penta skull side patch present');
  assert.equal(pentaSide.slot, 'side', 'Penta skull patch defaults to side slot');

  const svgSet = new Set([
    'assets/logos-svg/wwe/hardy-boyz/primary-1998-present.svg',
    'assets/logos-svg/wwe/rob-van-dam/primary-1996-present.svg',
    'assets/logos-svg/wwe/penta/alternate-2025-present.svg',
    'assets/logos-svg/wwe/penta/primary-2025-present.svg',
    'assets/logos-svg/wwe/wwe-summerslam/event-2000-2000.svg',
  ]);
  for (const rel of svgSet) assert.ok(existsSync(new URL(rel, root)), rel);
  const withSvg = buildCatalog({leagues: seed('leagues'), teams: seed('teams'), logos: seed('logos'), svgSet});
  const wweSvgs = withSvg.logos.filter(l => wweTeamIds.has(l.team) && l.svg).map(l => l.svg).sort();
  assert.deepEqual(wweSvgs, [
    'assets/logos-svg/wwe/hardy-boyz/primary-1998-present.svg',
    'assets/logos-svg/wwe/penta/alternate-2025-present.svg',
    'assets/logos-svg/wwe/penta/primary-2025-present.svg',
    'assets/logos-svg/wwe/rob-van-dam/primary-1996-present.svg',
    'assets/logos-svg/wwe/wwe-summerslam/event-2000-2000.svg',
  ]);
});
