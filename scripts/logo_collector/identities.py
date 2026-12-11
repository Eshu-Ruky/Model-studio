"""Team-name identities (name + period) within one franchise page.

SportsLogos.Net lists every earlier name of a franchise on the franchise's page,
and names can come back (Los Angeles Angels 1961-65, then again from 2016). One
`teams` row per (name, period):

* The "Primary Logos" history, in season order, gives the chain of names.
* Consecutive primary logos with the same name (or same "A / B" group) form one
  segment. A segment with one name ends in the year the next segment starts
  (the rename year is shared); a segment listing several names ends the year
  before.
* The league page says since when the franchise's current name has been used
  ("Los Angeles Angels 2016 - Pres"). If a segment lists that name together with
  an older one, it is split there.
* Slugs: the current identity keeps slugify(name). Earlier identities use
  slugify(name); when that is taken (same name in another period) they get
  slugify(name)-{from year}, e.g. los-angeles-angels-1961.
"""
from __future__ import annotations
import re

_URL_RE = re.compile(r"/logos/view/[^/]+/([^/]+?)-Logo/(\d{4})/([^/?#]+)/?$")


def _url_hint(rec: dict) -> tuple[str | None, int | None]:
    """Fallback (team_name, season_start) from SportsLogos.Net source_url when the card omitted a season label."""
    m = _URL_RE.search(rec.get("source_url") or "")
    if not m:
        return None, None
    name = m.group(1).replace("-", " ")
    if name.startswith("St "):
        name = "St. " + name[3:]
    year = int(m.group(2))
    # NBA/NHL URLs use the season end year (e.g. 1952 = 1951-52)
    if (rec.get("league") or "").upper() in ("NBA", "NHL"):
        year -= 1
    return name, year


def names_of(card_name: str) -> list[str]:
    return [n.strip() for n in (card_name or "").split(" / ") if n.strip()]


def _name_reaches(recs, name, start, year) -> bool:
    """True if a listing that names ONLY `name` (within this segment) covers `year`."""
    for r in recs:
        if names_of(r.get("card_team_name") or "") != [name]:
            continue
        s, e = r["season_start"], r["season_end"]
        if s is None or (start is not None and s < start):
            continue
        if e is not None and s <= year <= e:
            return True
    return False


def overlaps(a_from, a_to, b_from, b_to) -> bool:
    a_from = a_from if a_from is not None else -10**6
    b_from = b_from if b_from is not None else -10**6
    a_to = a_to if a_to is not None else 10**6
    b_to = b_to if b_to is not None else 10**6
    return a_from <= b_to and b_from <= a_to


def build_identities(recs: list[dict], current_name: str, current_from: int | None,
                     slugify) -> list[dict]:
    prim_entries = []
    for r in recs:
        url_name, url_start = _url_hint(r)
        is_primary = r.get("source_category") == "Primary Logos" or (
            r.get("season_start") is None and (r.get("source_url") or "").endswith("/Primary-Logo")
        )
        if not is_primary:
            continue
        start = r["season_start"] if r["season_start"] is not None else url_start
        if start is None:
            continue
        nm = names_of(r.get("card_team_name") or "")
        if r["season_start"] is None and url_name:
            nm = [url_name]
        if nm:
            prim_entries.append((start, nm))
    prim_entries.sort(key=lambda x: x[0])
    segs: list[dict] = []
    for start, nm in prim_entries:
        if segs and segs[-1]["names"] == nm:
            continue
        segs.append({"names": nm, "start": start})
    if not segs:
        starts = [r["season_start"] for r in recs if r["season_start"] is not None]
        segs = [{"names": [current_name], "start": min(starts) if starts else None}]

    # split a shared segment at the listed start of the current name
    if current_from is not None:
        out = []
        for i, sg in enumerate(segs):
            nxt = segs[i + 1]["start"] if i + 1 < len(segs) else None
            cur = [n for n in sg["names"] if n == current_name]
            oth = [n for n in sg["names"] if n != current_name]
            if cur and oth and sg["start"] is not None and sg["start"] < current_from \
                    and (nxt is None or nxt > current_from):
                out.append({"names": oth, "start": sg["start"]})
                out.append({"names": cur, "start": current_from})
            else:
                out.append(sg)
        segs = out

    idents: list[dict] = []
    for i, sg in enumerate(segs):
        nxt = segs[i + 1]["start"] if i + 1 < len(segs) else None
        single = len(sg["names"]) == 1
        for n in sg["names"]:
            if nxt is None:
                end = None
            elif single and _name_reaches(recs, n, sg["start"], nxt):
                end = nxt            # e.g. a 1961-1965 logo while the next name starts 1965
            else:
                end = nxt - 1
            idents.append({"name": n, "from": sg["start"], "to": end, "segment": i})

    # current identity: the last one carrying the current name
    current_idx = max((k for k, d in enumerate(idents) if d["name"] == current_name),
                      default=len(idents) - 1)
    if idents[current_idx]["to"] is not None:
        # franchise listed as past on the league page? keep its end
        pass
    used: set[str] = set()
    base_current = slugify(idents[current_idx]["name"])
    used.add(base_current)
    idents[current_idx]["slug"] = base_current
    idents[current_idx]["is_current"] = True
    for k, d in enumerate(idents):
        if k == current_idx:
            continue
        d["is_current"] = False
        base = slugify(d["name"])
        slug = base if base not in used else f"{base}-{d['from']}"
        n = 2
        while slug in used:
            slug = f"{base}-{d['from']}-{n}"; n += 1
        used.add(slug)
        d["slug"] = slug
    return idents


def assign_identity(rec: dict, idents: list[dict]) -> dict:
    """Pick the identity row for one logo listing.

    * Candidates: identities whose name is on the card ("A / B" lists several).
    * If the current identity is one of them and the logo is still in use
      (no end year), the logo goes to the current row.
    * Otherwise: the candidate in use when the logo was introduced, i.e. the one
      with the latest identity start <= logo start (ties: later segment). If the
      logo starts before every candidate, the earliest candidate.
    """
    names = names_of(rec.get("card_team_name") or rec.get("team_display_name") or "")
    s, e = rec["season_start"], rec["season_end"]
    cands = [d for d in idents if d["name"] in names] or list(idents)
    cur = next((d for d in cands if d["is_current"]), None)
    if cur is not None and e is None:
        return cur
    key = lambda d: (d["from"] if d["from"] is not None else -1, d["segment"])
    if e is None:
        # still in use but the current name is not on the card: use the latest
        # candidate identity
        return max(cands, key=key)
    if s is not None:
        started = [d for d in cands if d["from"] is None or d["from"] <= s]
        if started:
            d = max(started, key=key)
            if d["to"] is not None and s > d["to"]:
                # The same name came back later, but a different name was used in
                # between (Cincinnati Reds -> Redlegs/Reds -> Reds). A listing that
                # starts after every same-name candidate before it has ended belongs
                # to whichever identity of the franchise was in use at its start.
                covering = [e for e in idents
                            if (e["from"] is None or e["from"] <= s)
                            and (e["to"] is None or s <= e["to"])]
                if covering:
                    return max(covering, key=key)
            return d
    return min(cands, key=key)


def current_name_listed(names: list[str], current_name: str) -> bool:
    return current_name in names
