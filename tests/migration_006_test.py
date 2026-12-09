import glob, os, sqlite3, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def apply_all(db):
    for f in sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql'))):
        try:
            with open(f) as fh:
                db.executescript(fh.read())
        except Exception:
            db.rollback()
            db.execute('DROP TABLE IF EXISTS _m007_pre')
            raise
        finally:
            db.execute('PRAGMA foreign_keys = ON')


class Migration006(unittest.TestCase):
    def test_duplicate_image_path_rejected(self):
        db = sqlite3.connect(':memory:'); db.execute('PRAGMA foreign_keys = ON')
        apply_all(db)
        db.execute("insert into teams (league_id, name, slug) values (3, 'Angels', 'angels')")
        ins = "insert into logos (team_id, type, image_path, image_hash) values (1, 'primary', 'assets/logos/mlb/angels/a.png', ?)"
        db.execute(ins, ('h1',))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(ins, ('h2',))


if __name__ == '__main__':
    unittest.main()
