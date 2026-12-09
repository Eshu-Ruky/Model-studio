import glob, os, sqlite3, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Migration006(unittest.TestCase):
    def test_duplicate_image_path_rejected(self):
        db = sqlite3.connect(':memory:'); db.execute('PRAGMA foreign_keys = ON')
        for f in sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql'))):
            db.executescript(open(f).read())
        db.execute("insert into teams (league_id, name, slug) values (3, 'Angels', 'angels')")
        ins = "insert into logos (team_id, type, image_path, image_hash) values (1, 'primary', 'assets/logos/mlb/angels/a.png', ?)"
        db.execute(ins, ('h1',))
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(ins, ('h2',))


if __name__ == '__main__':
    unittest.main()
