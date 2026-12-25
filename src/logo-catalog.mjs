// Builds the logo catalog the editor loads (dist/data/logo-catalog.json) from the seed tables
// data/seed/{leagues,teams,logos}.json, the same rows the migrations load into SQLite.
// Pure functions, no file access: build.mjs reads the seeds, tests/logo-catalog.test.mjs feeds rows in.
// Seed rows are never changed here: corrections below only affect how the editor lists a logo.

// What each logo is, for browsing. logos.type is coarse (all cap art is 'cap'; champion, event and playoff logos are all
// 'event'), so the kind comes from the SportsLogos.net category at the end of logos.source_url, falling back to type.
// slot: where it goes on a cap by default (front = team logo, side = side patch); null = not placeable.
export const KINDS = {
  primary:            {label: 'Primary',          slot: 'front', order: 1},
  alternate:          {label: 'Alternate',        slot: 'front', order: 2},
  cap:                {label: 'Cap logo',         slot: 'front', order: 3},
  'batting-practice': {label: 'Batting practice', slot: 'front', order: 4},
  wordmark:           {label: 'Wordmark',         slot: 'front', order: 5},
  anniversary:        {label: 'Anniversary',      slot: 'side',  order: 6},
  champion:           {label: 'Championship',     slot: 'side',  order: 7},
  event:              {label: 'Event',            slot: 'side',  order: 8},
  memorial:           {label: 'Memorial',         slot: 'side',  order: 9},
  'cap-photo':        {label: 'Full cap picture', slot: null,    order: 10}, // a drawing of a whole cap: reference only, not a logo
  jersey:             {label: 'Jersey',           slot: null,    order: 11},
};
const BY_CATEGORY = {
  'Primary-Logo': 'primary', 'Alternate-Logo': 'alternate', 'Secondary-Logo': 'alternate', 'Alt-on-Dark-Logo': 'alternate',
  'Throwback-Logo': 'alternate', 'Cap-Logo': 'cap', 'Cap-': 'cap-photo', 'Batting-Practice-Logo': 'batting-practice',
  'Wordmark-Logo': 'wordmark', 'Anniversary-Logo': 'anniversary', 'Champion-Logo': 'champion', 'Event-Logo': 'event',
  'Special-Event-Logo': 'event', 'Playoffs-Logo': 'event', 'Memorial-Logo': 'memorial',
};
const BY_TYPE = {primary: 'primary', alternate: 'alternate', wordmark: 'wordmark', cap: 'cap', jersey: 'jersey', patch: 'memorial', anniversary: 'anniversary', event: 'event'};

// .../logos/view/<id>/<Team-Name>-Logo/<year>/<Category> -> {team, year, category}
export function parseSourceUrl(url){
  const m = /\/logos\/view\/[^/]+\/([^/]+?)-Logo\/(\d{4})\/([^/?#]+)\/?$/.exec(url || '');
  return m ? {team: m[1].replace(/-/g, ' ').replace(/^St /, 'St. '), year: +m[2], category: m[3]} : null;
}
export function kindOf(row){
  return BY_CATEGORY[parseSourceUrl(row.source_url)?.category] ?? BY_TYPE[row.type] ?? 'alternate';
}
// logos.placement (migration 008) wins; otherwise the kind's default
export function defaultSlot(row, kind = kindOf(row)){
  if (row.placement === 'front' || row.placement === 'side') return row.placement;
  return KINDS[kind]?.slot ?? null;
}

// {leagues, teams, logos, svgSet} seed rows -> compact catalog. Only placeable logos, and the leagues and teams that have them, are kept.
export function sidecarSvgPath(src){
  if (typeof src !== 'string' || !src.startsWith('assets/logos/')) return null;
  return 'assets/logos-svg/' + src.slice('assets/logos/'.length).replace(/\.[^./]+$/, '.svg');
}
export function buildCatalog({leagues, teams, logos, svgSet = null}){
  const teamById = new Map(teams.map(t => [t.id, t]));
  const leagueById = new Map(leagues.map(l => [l.id, l]));
  const leagueOf = r => leagueById.get(teamById.get(r.team_id)?.league_id)?.abbreviation;
  // The year in a SportsLogos URL is the season's end year in some leagues (NBA: 2017 = 2016-17). Learn each league's offset
  // from rows that have both, so a row with no season_start can take its year from the URL.
  const offsets = new Map();
  for (const r of logos){ const u = parseSourceUrl(r.source_url); if (!u || r.season_start == null) continue;
    const c = offsets.get(leagueOf(r)) ?? offsets.set(leagueOf(r), new Map()).get(leagueOf(r)); const d = u.year - r.season_start; c.set(d, (c.get(d) || 0) + 1); }
  const offset = lg => [...(offsets.get(lg) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

  const out = [], hidden = {};
  for (const r of logos){
    const t = teamById.get(r.team_id); if (!t) continue;
    const kind = kindOf(r), slot = defaultSlot(r, kind);
    if (!slot){ hidden[kind] = (hidden[kind] || 0) + 1; continue; }
    const l = {id: r.id, team: r.team_id, kind, slot, from: r.season_start ?? null, to: r.season_end ?? null, src: r.image_path, w: r.width ?? null, h: r.height ?? null};
    const svgCand = sidecarSvgPath(r.image_path);
    if (svgSet && svgCand && svgSet.has(svgCand)) l.svg = svgCand;
    // No season_start: the row was filed under an earlier name of the franchise with the identity's end year
    // (e.g. Milwaukee Hawks logos under Tri-Cities Blackhawks). The URL names the team and year the logo belongs to.
    const u = parseSourceUrl(r.source_url);
    if (r.season_start == null && u){ l.from = u.year - offset(leagueOf(r)); l.to = null; l.open = true; l.as = u.team; }
    out.push(l);
  }
  const usedTeams = new Set(out.map(l => l.team));
  // a team row with logos also keeps its franchise's current row, so every identity can be listed under its franchise
  for (const id of [...usedTeams]){ const cur = teamById.get(id)?.current_team_id; if (cur && teamById.has(cur)) usedTeams.add(cur); }
  const outTeams = teams.filter(t => usedTeams.has(t.id)).map(t => ({
    id: t.id, league: leagueById.get(t.league_id)?.abbreviation ?? null, city: t.city ?? null, name: t.name, slug: t.slug,
    from: t.active_from ?? null, to: t.active_to ?? null, franchise: t.current_team_id ?? t.id}));
  const usedLeagues = new Set(outTeams.map(t => t.league));
  return {
    version: 2,
    kinds: Object.fromEntries(Object.entries(KINDS).filter(([, k]) => k.slot).map(([id, k]) => [id, {label: k.label, slot: k.slot, order: k.order}])),
    leagues: leagues.filter(l => usedLeagues.has(l.abbreviation)).map(l => ({abbr: l.abbreviation, name: l.name})),
    teams: outTeams,
    logos: out,
    hidden, // counts of rows left out, by kind (e.g. full cap pictures)
  };
}
