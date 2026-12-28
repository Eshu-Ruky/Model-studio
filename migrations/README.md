# Migrations

Plain SQL for the leagues / teams / logos schema described in [`docs/database.md`](../docs/database.md).
Target: SQLite (Postgres notes are in each file). `001`–`006` add objects and are safe to apply twice. `007` rebuilds `logos` and `008` adds `logos.placement`. `007` re-runs safely (it copies every row again) until `008` has added `placement`; `008` is one-shot. Do not run `007` or `008` without the owner's OK, and back up the database file first. `008` adds a column once (SQLite has no `ADD COLUMN IF NOT EXISTS` here). Re-running `007` after `008` fails with `CHECK constraint failed: ok = 1`. That error means `logos` has a column `007` would drop, such as `placement` from `008`, so `007` refused and changed nothing. Whatever runs `007` must `ROLLBACK` on failure, run `DROP TABLE IF EXISTS _m007_pre`, and reset `PRAGMA foreign_keys = ON` in a `finally`. A failed precheck leaves that temp table on the connection, and a failed run leaves foreign keys off.

| File | Contents |
|---|---|
| `001_create_leagues.sql` | `leagues` |
| `002_create_teams.sql` | `teams` (with `current_team_id` for franchise history) |
| `003_create_logos.sql` | `logos` (type CHECK, UNIQUE `image_hash`, repo-relative `image_path` under `assets/logos/`) |
| `004_indexes.sql` | Indexes for the common queries |
| `005_seed_leagues.sql` | Seeds NHL, NFL, MLB, NBA, WWE |
| `006_integrity.sql` | UNIQUE index on `logos.image_path` |
| `007_logos_team_delete_restrict.sql` | **Table rebuild.** `logos.team_id` becomes ON DELETE RESTRICT. `image_hash` stays UNIQUE. `image_path` prefix check becomes case-sensitive. Aborts when `logos` has a column outside the copy list. Do not run without the owner's OK. Back up the database file first. |
| `008_logos_placement.sql` | Nullable `logos.placement` (`front`, `side`, `back`): the logo's default spot on a cap. Additive, one-shot. Do not run without the owner's OK. |

Try them on a throwaway database (in-memory or a temp file). Apply `001`–`006` as many times as you like. Apply `007` then `008`, in that order. `007` may be re-run until `008` lands; `008` runs once. Do not run `007` again after `008`.

```bash
python3 - <<'PY'
import sqlite3, glob
c = sqlite3.connect('/tmp/cap-studio-test.db')   # or ':memory:'
c.execute('PRAGMA foreign_keys = ON')
for f in sorted(glob.glob('migrations/0*.sql')):
    try:
        with open(f) as fh:
            c.executescript(fh.read())
    except Exception:
        c.rollback()
        c.execute('DROP TABLE IF EXISTS _m007_pre')
        raise
    finally:
        # 007 turns foreign keys off outside its transaction. The ON at the
        # end of that file does not run if a statement errors, and SQLite
        # ignores the pragma until the failed transaction is rolled back.
        c.execute('PRAGMA foreign_keys = ON')
    print('applied', f)
print(c.execute('select abbreviation from leagues order by id').fetchall())
PY
```

A second pass of this runner on the same database stops at `007`. That stop is by design. `001`–`006` apply again; `007` then refuses because `logos` already has a column the rebuild would drop, and `008` is not applied again.

Do not run these against a real or shared database without the owner's OK.
