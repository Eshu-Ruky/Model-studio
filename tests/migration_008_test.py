"""008 adds logos.placement. Throwaway in-memory database only.

python3 -m unittest tests.migration_008_test
"""
import glob
import os
import sqlite3
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE_COLS = (
    'id', 'team_id', 'type', 'season_start', 'season_end', 'image_path',
    'width', 'height', 'file_format', 'source_url', 'attribution',
    'license_notes', 'image_hash', 'created_at',
)


def files():
    return sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql')))


def connect():
    db = sqlite3.connect(':memory:')
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys = ON')
    return db


def apply(db, paths):
    for path in paths:
        try:
            with open(path) as fh:
                db.executescript(fh.read())
        except Exception:
            db.rollback()
            db.execute('DROP TABLE IF EXISTS _m007_pre')
            raise
        finally:
            db.execute('PRAGMA foreign_keys = ON')


def base_rows(db):
    sql = 'select ' + ', '.join(BASE_COLS) + ' from logos order by id'
    return [tuple(row) for row in db.execute(sql)]


class Migration008(unittest.TestCase):
    def test_placement_defaults_null_and_keeps_rows(self):
        all_files = files()
        pre = [path for path in all_files if os.path.basename(path) < '008']
        post = [path for path in all_files if os.path.basename(path).startswith('008')]
        self.assertEqual([os.path.basename(path) for path in post], ['008_logos_placement.sql'])

        db = connect()
        apply(db, pre)
        names = {row[1] for row in db.execute('pragma table_info(logos)')}
        self.assertNotIn('placement', names)

        db.execute("insert into teams (league_id, name, slug) values (3, 'Sample', 'sample')")
        db.execute(
            """insert into logos (
                 team_id, type, season_start, season_end, image_path, width, height,
                 file_format, source_url, attribution, license_notes, image_hash, created_at
               ) values (
                 1, 'primary', 1995, NULL, 'assets/logos/mlb/sample/primary.png',
                 40, 40, 'png', 'https://example.invalid/p', 'Example', 'personal',
                 'hash-p', '2020-01-02 00:00:00'
               )"""
        )
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'cap', 'assets/logos/mlb/sample/cap.png', 'hash-c')"
        )
        before = base_rows(db)
        self.assertEqual(len(before), 2)

        apply(db, post)
        self.assertEqual(base_rows(db), before)
        self.assertEqual(
            [row[0] for row in db.execute('select placement from logos order by id')],
            [None, None],
        )

        db.execute("update logos set placement = 'front' where image_hash = 'hash-p'")
        db.execute("update logos set placement = 'side' where image_hash = 'hash-c'")
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash, placement) "
            "values (1, 'patch', 'assets/logos/mlb/sample/patch.png', 'hash-b', 'back')"
        )
        self.assertEqual(
            [row[0] for row in db.execute('select placement from logos order by id')],
            ['front', 'side', 'back'],
        )
        for bad in ('side patch', 'Front', 'nope', ''):
            with self.subTest(bad=bad):
                with self.assertRaises(sqlite3.IntegrityError):
                    db.execute(
                        "insert into logos (team_id, type, image_path, image_hash, placement) "
                        "values (1, 'event', 'assets/logos/mlb/sample/bad.png', ?, ?)",
                        ('hash-' + bad, bad),
                    )
        db.execute("update logos set placement = NULL where image_hash = 'hash-p'")
        self.assertIsNone(db.execute(
            "select placement from logos where image_hash = 'hash-p'").fetchone()[0])
        # The other columns of that row are unchanged.
        self.assertEqual(base_rows(db)[0], before[0])

        with self.assertRaises(sqlite3.OperationalError):
            apply(db, post)
        db.rollback()
        self.assertEqual(
            [row[0] for row in db.execute('select placement from logos order by image_hash')],
            ['back', 'side', None],
        )


if __name__ == '__main__':
    unittest.main()
