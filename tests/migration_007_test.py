"""007 rebuilds logos. Throwaway in-memory database only.

python3 -m unittest tests.migration_007_test
"""
import glob
import os
import sqlite3
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COLS = (
    'id', 'team_id', 'type', 'season_start', 'season_end', 'image_path',
    'width', 'height', 'file_format', 'source_url', 'attribution',
    'license_notes', 'image_hash', 'created_at',
)


def migration_files():
    return sorted(glob.glob(os.path.join(ROOT, 'migrations', '0*.sql')))


def connect():
    db = sqlite3.connect(':memory:')
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys = ON')
    return db


def apply(db, files):
    for path in files:
        # 007 turns foreign_keys off outside its transaction. Roll back
        # first: SQLite ignores that pragma while a transaction is open.
        try:
            with open(path) as fh:
                db.executescript(fh.read())
        except Exception:
            db.rollback()
            db.execute('DROP TABLE IF EXISTS _m007_pre')
            raise
        finally:
            db.execute('PRAGMA foreign_keys = ON')


def rows(db):
    sql = 'select ' + ', '.join(COLS) + ' from logos order by id'
    return [tuple(row) for row in db.execute(sql)]


class Migration007(unittest.TestCase):
    def test_rebuild_keeps_rows_and_restricts_team_delete(self):
        files = migration_files()
        pre = [path for path in files if not os.path.basename(path).startswith('007')]
        # 008 and anything after it must not run before the rebuild under test.
        pre = [path for path in pre if os.path.basename(path) < '007']
        post = [path for path in files if os.path.basename(path).startswith('007')]
        self.assertEqual(len(post), 1, post)

        db = connect()
        apply(db, pre)
        before_sql = db.execute("select sql from sqlite_master where type = 'table' and name = 'logos'").fetchone()[0]
        self.assertIn('ON DELETE CASCADE', before_sql)
        self.assertIn('image_hash', before_sql)
        self.assertIn('UNIQUE', before_sql)
        # The old prefix check is case-insensitive. Confirm that, then tighten it.
        db.execute("insert into teams (league_id, name, slug) values (3, 'Sample', 'sample')")
        db.execute("insert into teams (league_id, name, slug) values (3, 'Other', 'other')")
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'primary', 'ASSETS/LOGOS/mlb/sample/old.png', 'hash-upper')"
        )

        db.execute(
            """insert into logos (
                 team_id, type, season_start, season_end, image_path, width, height,
                 file_format, source_url, attribution, license_notes, image_hash, created_at
               ) values (
                 1, 'primary', 1995, NULL, 'assets/logos/mlb/sample/primary-1995-present.png',
                 100, 80, 'png', 'https://example.invalid/a', 'Example', 'personal',
                 'hash-a', '2020-01-01 00:00:00'
               )"""
        )
        db.execute(
            """insert into logos (
                 team_id, type, season_start, season_end, image_path, width, height,
                 file_format, source_url, attribution, license_notes, image_hash
               ) values (
                 1, 'cap', 2001, 2004, 'assets/logos/mlb/sample/cap-2001-2004.gif',
                 10, 10, 'gif', 'https://example.invalid/b', 'Example', 'personal', 'hash-b'
               )"""
        )
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (2, 'patch', 'assets/logos/mlb/other/patch.png', 'hash-c')"
        )
        # The uppercase path cannot survive the stricter check. Remove it
        # before the rebuild; a separate test covers the rollback.
        db.execute("delete from logos where image_hash = 'hash-upper'")
        before = rows(db)
        self.assertEqual(len(before), 3)

        apply(db, post)
        self.assertEqual(rows(db), before)

        sql = db.execute("select sql from sqlite_master where type = 'table' and name = 'logos'").fetchone()[0]
        self.assertIn('ON DELETE RESTRICT', sql)
        self.assertNotIn('ON DELETE CASCADE', sql)
        self.assertRegex(sql, r'image_hash\s+TEXT\s+NOT NULL UNIQUE')
        self.assertNotIn('UNIQUE (team_id, type, season_start, image_hash)', sql)
        self.assertIn("GLOB 'assets/logos/?*'", sql)
        self.assertNotIn("LIKE 'assets/logos/", sql)

        names = {row[0] for row in db.execute(
            "select name from sqlite_master where type = 'index' and tbl_name = 'logos'")}
        for name in (
            'ux_logos_image_path',
            'idx_logos_team_type_seasons',
            'idx_logos_season_start',
            'idx_logos_season_end',
            'idx_logos_type_team',
        ):
            self.assertIn(name, names)

        fk = db.execute('pragma foreign_key_list(logos)').fetchone()
        self.assertEqual(fk['table'], 'teams')
        self.assertEqual(fk['from'], 'team_id')
        self.assertEqual(fk['on_delete'], 'RESTRICT')

        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(
                "insert into logos (team_id, type, image_path, image_hash) "
                "values (2, 'primary', 'assets/logos/mlb/other/other.png', 'hash-a')"
            )
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(
                "insert into logos (team_id, type, image_path, image_hash) "
                "values (2, 'primary', 'assets/logos/mlb/sample/primary-1995-present.png', 'hash-d')"
            )
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(
                "insert into logos (team_id, type, image_path, image_hash) "
                "values (2, 'primary', 'ASSETS/LOGOS/mlb/other/x.png', 'hash-e')"
            )
        with self.assertRaises(sqlite3.IntegrityError):
            db.execute(
                "insert into logos (team_id, type, image_path, image_hash) "
                "values (99, 'primary', 'assets/logos/mlb/other/y.png', 'hash-f')"
            )

        with self.assertRaises(sqlite3.IntegrityError):
            db.execute('delete from teams where id = 1')
        self.assertEqual(db.execute('select count(*) from logos').fetchone()[0], 3)

        db.execute('delete from logos where team_id = 2')
        db.execute('delete from teams where id = 2')
        self.assertIsNone(db.execute('select id from teams where id = 2').fetchone())

        again = rows(db)
        apply(db, post)
        self.assertEqual(rows(db), again)
        self.assertEqual(list(db.execute('pragma foreign_key_check')), [])

        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'wordmark', 'assets/logos/mlb/sample/wordmark.png', 'hash-g')"
        )
        self.assertIsNotNone(db.execute(
            "select created_at from logos where image_hash = 'hash-g'").fetchone()[0])

    def test_failed_rebuild_rolls_back(self):
        files = [path for path in migration_files() if os.path.basename(path) < '007']
        rebuild = next(path for path in migration_files() if os.path.basename(path).startswith('007'))
        db = connect()
        apply(db, files)
        db.execute("insert into teams (league_id, name, slug) values (3, 'Sample', 'sample')")
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'primary', 'ASSETS/LOGOS/x.png', 'hash-upper')"
        )
        db.execute(
            "insert into logos (team_id, type, image_path, image_hash) "
            "values (1, 'cap', 'assets/logos/mlb/sample/cap.png', 'hash-ok')"
        )
        before = rows(db)
        with self.assertRaises(sqlite3.Error):
            with open(rebuild) as fh:
                db.executescript(fh.read())
        db.rollback()
        db.execute('PRAGMA foreign_keys = ON')
        self.assertEqual(rows(db), before)
        sql = db.execute("select sql from sqlite_master where type = 'table' and name = 'logos'").fetchone()[0]
        self.assertIn('ON DELETE CASCADE', sql)
        self.assertIsNone(db.execute(
            "select name from sqlite_master where name = 'logos_new'").fetchone())


if __name__ == '__main__':
    unittest.main()
