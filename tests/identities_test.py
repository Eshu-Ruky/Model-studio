"""Unit tests for scripts/logo_collector/identities.py (missing season_start fallback)."""
import re, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "logo_collector"))
from identities import build_identities, assign_identity  # noqa: E402

slugify = lambda s: re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


class IdentitiesUrlFallbackTest(unittest.TestCase):
    def test_nba_missing_season_labels_create_historical_identities(self):
        recs = [
            {"league": "NBA", "source_category": "Primary Logos", "card_team_name": "Tri-Cities Blackhawks",
             "season_start": 1949, "season_end": 1950,
             "source_url": "https://www.sportslogos.net/logos/view/5658/Tri-Cities-Blackhawks-Logo/1950/Primary-Logo"},
            {"league": "NBA", "source_category": "Primary Logos", "card_team_name": "Tri-Cities Blackhawks",
             "season_start": None, "season_end": None,
             "source_url": "https://www.sportslogos.net/logos/view/24215541952/Milwaukee-Hawks-Logo/1952/Primary-Logo"},
            {"league": "NBA", "source_category": "Primary Logos", "card_team_name": "Tri-Cities Blackhawks",
             "season_start": None, "season_end": None,
             "source_url": "https://www.sportslogos.net/logos/view/5660/St-Louis-Hawks-Logo/1956/Primary-Logo"},
            {"league": "NBA", "source_category": "Primary Logos", "card_team_name": "Atlanta Hawks",
             "season_start": 1968, "season_end": None,
             "source_url": "https://www.sportslogos.net/logos/view/220/Atlanta-Hawks-Logo/1969/Primary-Logo"},
        ]
        idents = build_identities(recs, "Atlanta Hawks", 1968, slugify)
        by_slug = {d["slug"]: d for d in idents}
        self.assertEqual(set(by_slug), {"tri-cities-blackhawks", "milwaukee-hawks", "st-louis-hawks", "atlanta-hawks"})
        self.assertEqual((by_slug["tri-cities-blackhawks"]["from"], by_slug["tri-cities-blackhawks"]["to"]), (1949, 1950))
        self.assertEqual((by_slug["milwaukee-hawks"]["from"], by_slug["milwaukee-hawks"]["to"]), (1951, 1954))
        self.assertEqual((by_slug["st-louis-hawks"]["from"], by_slug["st-louis-hawks"]["to"]), (1955, 1967))
        self.assertEqual((by_slug["atlanta-hawks"]["from"], by_slug["atlanta-hawks"]["to"]), (1968, None))
        # Current identity flag
        self.assertTrue(by_slug["atlanta-hawks"]["is_current"])
        # Assigns a Milwaukee Hawks wordmark to milwaukee-hawks
        got = assign_identity({"card_team_name": "Milwaukee Hawks", "season_start": 1951, "season_end": 1954}, idents)
        self.assertEqual(got["slug"], "milwaukee-hawks")


if __name__ == "__main__":
    unittest.main()
