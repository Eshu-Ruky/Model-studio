"""python3 -m unittest discover -s tests -p '*_test.py'   (stdlib only; uses an in-memory DB)"""
import glob, os, sqlite3, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def migration_paths():
    return sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql')))


def apply_file(db, path):
    # 007 turns foreign_keys off outside its transaction. Roll back first:
    # SQLite ignores that pragma while a transaction is still open.
    try:
        with open(path) as fh:
            db.executescript(fh.read())
    except Exception:
        db.rollback()
        db.execute('DROP TABLE IF EXISTS _m007_pre')
        raise
    finally:
        db.execute('PRAGMA foreign_keys = ON')


def fresh():
    db = sqlite3.connect(':memory:')
    db.execute('PRAGMA foreign_keys = ON')
    for f in migration_paths():
        apply_file(db, f)
    return db


class Migrations(unittest.TestCase):
    def test_apply_twice_is_safe(self):
        # 001–006 are repeatable. 007 rebuilds logos and 008 adds placement;
        # both are one-shot. Re-applying 007 after 008 is covered separately.
        db = sqlite3.connect(':memory:')
        db.execute('PRAGMA foreign_keys = ON')
        files = migration_paths()
        repeatable = [f for f in files if os.path.basename(f) < '007']
        one_shot = [f for f in files if os.path.basename(f) >= '007']
        self.assertEqual(len(repeatable), 6)
        self.assertEqual(
            [os.path.basename(f) for f in one_shot],
            ['007_logos_team_delete_restrict.sql', '008_logos_placement.sql'],
        )
        for _ in range(2):
            for f in repeatable:
                apply_file(db, f)
        for f in one_shot:
            apply_file(db, f)
        self.assertEqual(db.execute('select count(*) from leagues').fetchone()[0], 5)
        cols = [row[1] for row in db.execute('pragma table_info(logos)')]
        self.assertIn('placement', cols)

    def test_reapply_007_keeps_placement(self):
        db = fresh()
        db.execute("insert into teams (league_id, name, slug) values (3, 'Angels', 'angels')")
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'primary', 'assets/logos/mlb/angels/a.png', 'hash-a')")
        db.execute("update logos set placement = 'front' where image_hash = 'hash-a'")
        count = db.execute('select count(*) from logos').fetchone()[0]
        rebuild = next(f for f in migration_paths() if os.path.basename(f).startswith('007'))
        with self.assertRaises(sqlite3.IntegrityError) as caught:
            apply_file(db, rebuild)
        self.assertIn('CHECK constraint failed: ok = 1', str(caught.exception))
        cols = [row[1] for row in db.execute('pragma table_info(logos)')]
        self.assertIn('placement', cols)
        self.assertEqual(
            db.execute("select placement from logos where image_hash = 'hash-a'").fetchone()[0],
            'front')
        self.assertEqual(db.execute('select count(*) from logos').fetchone()[0], count)
        temp_tables = [row[0] for row in db.execute(
            "select name from sqlite_temp_master where type = 'table'")]
        self.assertNotIn('_m007_pre', temp_tables)

    def test_foreign_keys_on_after_failed_007(self):
        db = sqlite3.connect(':memory:')
        db.execute('PRAGMA foreign_keys = ON')
        files = migration_paths()
        for f in files:
            if os.path.basename(f) >= '007':
                break
            apply_file(db, f)
        db.execute("insert into teams (league_id, name, slug) values (3, 'Angels', 'angels')")
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'primary', 'ASSETS/LOGOS/x.png', 'hash-upper')")
        count = db.execute('select count(*) from logos').fetchone()[0]
        rebuild = next(f for f in files if os.path.basename(f).startswith('007'))
        with self.assertRaises(sqlite3.IntegrityError):
            apply_file(db, rebuild)
        self.assertEqual(db.execute('PRAGMA foreign_keys').fetchone()[0], 1)
        self.assertEqual(db.execute('select count(*) from logos').fetchone()[0], count)

    def test_league_ids_match_collector_assumption(self):
        got = dict(db_row for db_row in fresh().execute('select abbreviation, id from leagues'))
        self.assertEqual(got, {'NHL': 1, 'NFL': 2, 'MLB': 3, 'NBA': 4, 'WWE': 5})

    def test_constraints_reject_bad_rows(self):
        db = fresh()
        db.execute("insert into teams (league_id, name, slug) values (3, 'Angels', 'angels')")
        bad = [
            "insert into teams (league_id, name, slug) values (3, 'X', 'Bad Slug')",
            "insert into teams (league_id, name, slug) values (3, 'X', 'angels')",
            "insert into teams (league_id, name, slug, active_from, active_to) values (3, 'X', 'x', 2000, 1990)",
            "insert into logos (team_id, type, image_path, image_hash) values (1, 'primary', '../x.png', 'a')",
            "insert into logos (team_id, type, image_path, image_hash) values (1, 'primary', 'assets/logos/../x.png', 'b')",
            "insert into logos (team_id, type, image_path, image_hash) values (1, 'nope', 'assets/logos/x.png', 'c')",
            "insert into logos (team_id, type, image_path, image_hash) values (99, 'primary', 'assets/logos/x.png', 'd')",
        ]
        for sql in bad:
            with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError):
                db.execute(sql)

    def test_team_season_lookup_uses_an_index(self):
        db = fresh()
        plan = ' '.join(r[3] for r in db.execute(
            "explain query plan select * from logos where team_id = 1 and type = 'primary' "
            "and season_start <= 2010 and (season_end is null or season_end >= 2010)"))
        self.assertIn('USING INDEX', plan)
        self.assertNotIn('SCAN', plan)


if __name__ == '__main__':
    unittest.main()
