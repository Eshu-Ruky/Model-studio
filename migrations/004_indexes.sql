-- 004_indexes.sql
-- Indexes for common queries. Additive: safe to re-run.
-- (Primary keys and UNIQUE constraints already have their own indexes:
--  leagues.abbreviation, teams(league_id, slug), logos.image_hash.)

-- Current logo for team X: seek by team (+ type), then season range
CREATE INDEX IF NOT EXISTS idx_logos_team_type_seasons
  ON logos (team_id, type, season_start, season_end);

-- All logos for season Y: range on season_start, filter on season_end
CREATE INDEX IF NOT EXISTS idx_logos_season_start
  ON logos (season_start);
CREATE INDEX IF NOT EXISTS idx_logos_season_end
  ON logos (season_end);

-- All patches for league Z: league -> teams -> logos of type 'patch'
CREATE INDEX IF NOT EXISTS idx_teams_league_id
  ON teams (league_id);
CREATE INDEX IF NOT EXISTS idx_logos_type_team
  ON logos (type, team_id);

-- Franchise history: follow current_team_id
CREATE INDEX IF NOT EXISTS idx_teams_current_team_id
  ON teams (current_team_id);

-- Postgres: same statements work unchanged.
