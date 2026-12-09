# Migrations

Plain SQL for the leagues / teams / logos schema described in [`docs/database.md`](../docs/database.md).
Target: SQLite (Postgres notes are in each file). All files are additive and safe to re-run.

| File | Contents |
|---|---|
| `001_create_leagues.sql` | `leagues` |
| `002_create_teams.sql` | `teams` (with `current_team_id` for franchise history) |
| `003_create_logos.sql` | `logos` (type CHECK, UNIQUE `image_hash`, repo-relative `image_path` under `assets/logos/`) |
| `004_indexes.sql` | Indexes for the common queries |
| `005_seed_leagues.sql` | Seeds NHL, NFL, MLB, NBA |
| `006_integrity.sql` | UNIQUE index on `logos.image_path` |

Try them on a throwaway database (in-memory or a temp file):

```bash
python3 - <<'PY'
import sqlite3, glob
c = sqlite3.connect('/tmp/cap-studio-test.db')   # or ':memory:'
c.execute('PRAGMA foreign_keys = ON')
for f in sorted(glob.glob('migrations/0*.sql')):
    c.executescript(open(f).read())
    print('applied', f)
print(c.execute('select abbreviation from leagues order by id').fetchall())
PY
```

Do not run these against a real or shared database without the owner's OK.
