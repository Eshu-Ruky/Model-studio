"""The collector's seed columns must match the merged migrations (001-008).

Run: python3 -m unittest discover -s scripts/logo_collector/tests
"""
import glob
import sqlite3
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))

import collector  # noqa: E402


def migrated_columns(table: str) -> list[str]:
    db = sqlite3.connect(":memory:")
    for f in sorted(glob.glob(str(REPO / "migrations" / "0*.sql"))):
        db.executescript(Path(f).read_text())
    return [r[1] for r in db.execute(f"pragma table_info({table})")]


class SeedColumns(unittest.TestCase):
    def test_logos_columns_match_migrations(self):
        self.assertEqual(set(collector.LOGO_COLUMNS), set(migrated_columns("logos")))

    def test_placement_is_part_of_logos_seed(self):
        self.assertIn("placement", migrated_columns("logos"))
        self.assertIn("placement", collector.LOGO_COLUMNS)

    def test_teams_and_leagues_columns_match_migrations(self):
        self.assertEqual(set(collector.TEAM_COLUMNS), set(migrated_columns("teams")))
        self.assertEqual(set(collector.LEAGUE_COLUMNS), set(migrated_columns("leagues")))


if __name__ == "__main__":
    unittest.main()
