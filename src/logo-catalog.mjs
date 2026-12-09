// Builds the logo catalog the editor loads (dist/data/logo-catalog.json) from the seed tables
// data/seed/{leagues,teams,logos}.json, the same rows the migrations load into SQLite.
// Pure functions, no file access: build.mjs reads the seeds, tests/logo-catalog.test.mjs feeds rows in.

// Where a logo goes on a cap when the logos.placement column (migration 008) is null.
const SIDE_TYPES = new Set(['patch', 'anniversary', 'event']);
export function defaultSlot(row){
  if (row.placement === 'front' || row.placement === 'side') return row.placement;
  if (row.type === 'jersey') return null;
  return SIDE_TYPES.has(row.type) ? 'side' : 'front';
}

// {leagues, teams, logos} seed rows -> compact catalog. Only leagues and teams that have logos are kept.
export function buildCatalog({leagues, teams, logos}){
  const teamById = new Map(teams.map(t => [t.id, t]));
  const leagueById = new Map(leagues.map(l => [l.id, l]));
  const out = [];
  for (const r of logos){
    const t = teamById.get(r.team_id); if (!t) continue;
    const slot = defaultSlot(r); if (!slot) continue;
    out.push({id:r.id, team:r.team_id, type:r.type, slot, from:r.season_start ?? null, to:r.season_end ?? null, src:r.image_path, w:r.width ?? null, h:r.height ?? null});
  }
  const usedTeams = new Set(out.map(l => l.team));
  // a team row with logos also keeps its franchise's current row, so every identity can be listed under its franchise
  for (const id of [...usedTeams]){ const cur = teamById.get(id)?.current_team_id; if (cur && teamById.has(cur)) usedTeams.add(cur); }
  const outTeams = teams.filter(t => usedTeams.has(t.id)).map(t => ({
    id:t.id, league:leagueById.get(t.league_id)?.abbreviation ?? null, city:t.city ?? null, name:t.name, slug:t.slug,
    from:t.active_from ?? null, to:t.active_to ?? null, franchise:t.current_team_id ?? t.id}));
  const usedLeagues = new Set(outTeams.map(t => t.league));
  return {
    version:1,
    leagues:leagues.filter(l => usedLeagues.has(l.abbreviation)).map(l => ({abbr:l.abbreviation, name:l.name})),
    teams:outTeams,
    logos:out,
  };
}
