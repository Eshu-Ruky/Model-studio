// node --test tests/*.test.mjs   (no dependencies)
// Runs the pure <logo-filter> block of src/editor.html in Node: season/year range filtering,
// decade presets, active filter counts, and mobile filter bottom sheet wiring.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const editor = readFileSync(new URL('../src/editor.html', import.meta.url), 'utf8');
const code = editor.match(/\/\/ <logo-filter>[^\n]*\n([\s\S]*?)\/\/ <\/logo-filter>/)[1];
const {
  YEAR_PRESETS, parseYearInput, normalizeYearRange, logoYearBounds,
  matchesYearRange, activeYearPreset, activeFilterCount, filterTeamLogos,
} = new Function(code + '\nreturn {YEAR_PRESETS, parseYearInput, normalizeYearRange, logoYearBounds, matchesYearRange, activeYearPreset, activeFilterCount, filterTeamLogos};')();

test('parseYearInput and normalizeYearRange handle valid, empty, invalid, and inverted inputs', () => {
  assert.equal(parseYearInput(''), null);
  assert.equal(parseYearInput(null), null);
  assert.equal(parseYearInput('199'), null);
  assert.equal(parseYearInput('abc'), null);
  assert.equal(parseYearInput('1998'), 1998);
  assert.equal(parseYearInput(2024), 2024);

  assert.deepEqual(normalizeYearRange(null, null), {from: null, to: null});
  assert.deepEqual(normalizeYearRange('1990', '1999'), {from: 1990, to: 1999});
  assert.deepEqual(normalizeYearRange(2015, 1995), {from: 1995, to: 2015}, 'swaps inverted range');
});

test('logoYearBounds finds min/max years and includes current year for active logos', () => {
  const logos = [
    {id: 1, from: 1962, to: 1978},
    {id: 2, from: 2012, to: null},
    {id: 3, from: null, to: null},
  ];
  assert.deepEqual(logoYearBounds(logos, 2026), {min: 1962, max: 2026});
  assert.deepEqual(logoYearBounds([{id: 1, from: 1985, to: 1994}], 2026), {min: 1985, max: 1994});
  assert.equal(logoYearBounds([{id: 1, from: null, to: null}], 2026), null);
});

test('matchesYearRange checks span overlap for closed, active, single-year open, and unknown-year logos', () => {
  const closed = {id: 1, from: 1993, to: 1999};
  const active = {id: 2, from: 2015, to: null};
  const inferred = {id: 3, from: 1957, to: null, open: true};
  const unknown = {id: 4, from: null, to: null};

  assert.equal(matchesYearRange(unknown, null, null), true, 'no filter keeps unknown years');
  assert.equal(matchesYearRange(unknown, 1990, 2000), false, 'active year filter excludes unknown years');

  assert.equal(matchesYearRange(closed, 1990, 1995), true, 'overlaps end of range');
  assert.equal(matchesYearRange(closed, 1999, 2005), true, 'touches boundary year');
  assert.equal(matchesYearRange(closed, 2000, 2009), false, 'after closed range');
  assert.equal(matchesYearRange(closed, 1980, 1992), false, 'before closed range');

  assert.equal(matchesYearRange(active, 2020, null), true, 'active logo matches 2020s');
  assert.equal(matchesYearRange(active, 2010, 2014), false, 'active logo started in 2015');

  assert.equal(matchesYearRange(inferred, 1950, 1960), true, 'inferred single-year logo matches its decade');
  assert.equal(matchesYearRange(inferred, 1960, 1970), false, 'inferred single-year logo does not extend to infinity');
});

test('activeYearPreset and activeFilterCount track non-default filter state', () => {
  assert.ok(YEAR_PRESETS.length >= 5);
  assert.equal(activeYearPreset(null, null), 'all');
  assert.equal(activeYearPreset(1990, 1999), '1990s');
  assert.equal(activeYearPreset(2020, null), '2020s');
  assert.equal(activeYearPreset(1991, 1998), null);

  assert.equal(activeFilterCount({era: 'all', yearFrom: null, yearTo: null, kind: 'suggested'}), 0);
  assert.equal(activeFilterCount({era: 't:12', yearFrom: null, yearTo: null, kind: 'suggested'}), 1);
  assert.equal(activeFilterCount({era: 't:12', yearFrom: 1990, yearTo: 1999, kind: 'primary'}), 3);
});

test('filterTeamLogos combines era, year range, kind, and suggested fallback cleanly', () => {
  const logos = [
    {id: 1, team: 10, kind: 'primary', slot: 'front', from: 1985, to: 1994},
    {id: 2, team: 10, kind: 'anniversary', slot: 'side', from: 1995, to: 1995},
    {id: 3, team: 11, kind: 'primary', slot: 'front', from: 2018, to: null},
  ];
  const r1 = filterTeamLogos(logos, {yearFrom: 1990, yearTo: 1999, wantSlot: 'front'});
  assert.deepEqual(r1.shown.map(l => l.id), [1]);
  assert.equal(r1.fellBack, false);

  // Only a side patch exists in 1995–1996, so asking for front suggested falls back to all in-filter logos
  const r2 = filterTeamLogos(logos, {yearFrom: 1995, yearTo: 1996, wantSlot: 'front'});
  assert.deepEqual(r2.shown.map(l => l.id), [2]);
  assert.equal(r2.fellBack, true);

  // Out-of-range filter returns empty without fallback
  const r3 = filterTeamLogos(logos, {yearFrom: 1920, yearTo: 1930, wantSlot: 'front'});
  assert.deepEqual(r3.shown, []);
  assert.equal(r3.fellBack, false);

  // Era + year combined
  const r4 = filterTeamLogos(logos, {era: 't:11', yearFrom: 2010, yearTo: 2025, wantSlot: 'front'});
  assert.deepEqual(r4.shown.map(l => l.id), [3]);
});

test('editor wires year range inputs, decade chips, and mobile filter bottom sheet', () => {
  for (const id of [
    'lbYearFrom', 'lbYearTo', 'lbYearClear', 'lbDecades',
    'lbFilterBtn', 'lbFilterBadge', 'lbFilterBackdrop', 'lbFilterSheet',
    'lbSheetEra', 'lbSheetYearFrom', 'lbSheetYearTo', 'lbSheetDecades', 'lbSheetKinds',
    'lbFilterReset', 'lbFilterClose', 'lbFilterApply',
  ]) {
    assert.ok(editor.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(editor, /@media\(max-width:900px\)[\s\S]*\.lb-filters-desktop,#lbEra\{display:none\}/);
  assert.match(editor, /@media\(max-width:900px\)[\s\S]*\.lb-filter-btn\{display:inline-flex\}/);
});
