-- 005_seed_leagues.sql
-- Seeds the five leagues. Idempotent (INSERT OR IGNORE on the UNIQUE abbreviation).

INSERT OR IGNORE INTO leagues (name, abbreviation) VALUES
  ('National Hockey League',          'NHL'),
  ('National Football League',        'NFL'),
  ('Major League Baseball',           'MLB'),
  ('National Basketball Association', 'NBA'),
  ('World Wrestling Entertainment',   'WWE');

-- Postgres: INSERT INTO leagues (name, abbreviation) VALUES (...) ON CONFLICT (abbreviation) DO NOTHING;
