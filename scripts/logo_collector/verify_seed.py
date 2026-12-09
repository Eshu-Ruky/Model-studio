#!/usr/bin/env python3
"""Load the seed files into a throwaway SQLite DB built from migrations/*.sql.

Never touches a real database: the DB is created in a temp dir (or :memory:).
Checks every row against the migrations' constraints and that each image_path
exists on disk with the recorded sha256.

    python3 scripts/logo_collector/verify_seed.py [--seed-dir data/seed]
"""
import argparse, glob, hashlib, json, sqlite3, sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed-dir", default=str(REPO_ROOT / "data" / "seed"))
    ap.add_argument("--migrations", default=str(REPO_ROOT / "migrations"))
    a = ap.parse_args()
    seed = Path(a.seed_dir)
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys = ON")
    for f in sorted(glob.glob(str(Path(a.migrations) / "0*.sql"))):
        db.executescript(open(f).read())
    leagues = {r[1]: r[0] for r in db.execute("select id, abbreviation from leagues")}
    for row in json.loads((seed / "leagues.json").read_text()):
        assert leagues.get(row["abbreviation"]) == row["id"], f"league id mismatch {row}"
    teams = json.loads((seed / "teams.json").read_text())
    cols = lambda t: [r[1] for r in db.execute(f"pragma table_info({t})")]
    for t in ("teams", "logos"):
        rows = json.loads((seed / f"{t}.json").read_text())
        if rows and set(rows[0]) != set(cols(t)):
            sys.exit(f"{t}: seed columns {sorted(rows[0])} != table columns {sorted(cols(t))}")
    # parents before children (current_team_id is a self-reference)
    for t in sorted(teams, key=lambda t: t["current_team_id"] is not None):
        db.execute(f"insert into teams ({','.join(t)}) values ({','.join('?' * len(t))})", list(t.values()))
    logos = json.loads((seed / "logos.json").read_text())
    for l in logos:
        db.execute(f"insert into logos ({','.join(l)}) values ({','.join('?' * len(l))})", list(l.values()))
        p = REPO_ROOT / l["image_path"]
        assert p.exists(), f"missing file {p}"
        assert hashlib.sha256(p.read_bytes()).hexdigest() == l["image_hash"], f"hash mismatch {p}"
    db.commit()
    print(f"OK: {len(leagues)} leagues, {len(teams)} teams, {len(logos)} logos loaded into a throwaway SQLite DB")
    for q, label in [
        ("select t.slug, count(*) from logos l join teams t on t.id=l.team_id group by 1 order by 1", "logos per team"),
        ("select type, count(*) from logos group by 1 order by 1", "logos per type"),
    ]:
        print(label + ":", db.execute(q).fetchall())


if __name__ == "__main__":
    main()
