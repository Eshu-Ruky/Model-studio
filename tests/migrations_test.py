"""python3 -m unittest discover -s tests -p '*_test.py'   (stdlib only; uses an in-memory DB)"""
import glob, os, sqlite3, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def fresh():
    db = sqlite3.connect(':memory:')
    db.execute('PRAGMA foreign_keys = ON')
    for f in sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql'))):
        db.executescript(open(f).read())
    return db


class Migrations(unittest.TestCase):
    def test_apply_twice_is_safe(self):
        db = fresh()
        for f in sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql'))):
            db.executescript(open(f).read())
        self.assertEqual(db.execute('select count(*) from leagues').fetchone()[0], 4)

    def test_league_ids_match_collector_assumption(self):
        got = dict(db_row for db_row in fresh().execute('select abbreviation, id from leagues'))
        self.assertEqual(got, {'NHL': 1, 'NFL': 2, 'MLB': 3, 'NBA': 4})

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
