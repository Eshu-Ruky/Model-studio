#!/usr/bin/env python3
"""Polite, resumable logo collector for sportslogos.net (personal research use).

Walks league -> team (franchise page, which includes predecessor names) -> logo
category -> logo view page -> full-size image, and writes images plus seed
metadata shaped like the `logos` table.

Politeness: one request at a time, a random 2-3 s pause before every network
request, an honest User-Agent, robots.txt obeyed, and every response cached on
disk so nothing is fetched twice. Re-running resumes where it stopped.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import random
import re
import sys
import time
from dataclasses import dataclass, field, asdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup
from PIL import Image, UnidentifiedImageError

BASE = "https://www.sportslogos.net"
USER_AGENT = "CapStudioLogoCollector/1.0 (personal research)"
ATTRIBUTION = "Chris Creamer's SportsLogos.Net"
LICENSE_NOTES = ("Trademark of the team/league. Image via SportsLogos.Net; "
                 "site permits personal, non-commercial reference use only.")
REPO_ROOT = Path(__file__).resolve().parents[2]

# League abbreviation -> (site league id, league page path)
LEAGUES = {
    "MLB": (4, "/teams/list_by_league/4/Major-League-Baseball-Logos/MLB-Logos/"),
    "NFL": (7, "/teams/list_by_league/7/National-Football-League-Logos/NFL-Logos/"),
    "NBA": (6, "/teams/list_by_league/6/National-Basketball-Association-Logos/NBA-Logos/"),
    "NHL": (1, "/teams/list_by_league/1/National-Hockey-League-Logos/NHL-Logos/"),
}
LEAGUE_NAMES = {
    "MLB": "Major League Baseball", "NFL": "National Football League",
    "NBA": "National Basketball Association", "NHL": "National Hockey League",
}

# Site category (team-page section heading, minus team name and " History")
# -> logos.type. Categories not listed here are skipped (tickets, programs...).
# Full-uniform drawings are typed "jersey"; source_category keeps the detail
# ("Home Uniforms", "Road Uniforms", ...) so they can be split out later.
CATEGORY_TYPES = {
    "Primary Logos": "primary",
    "Alternate Logos": "alternate",
    "Batting Practice Logos": "alternate",
    "Wordmark Logos": "wordmark",
    "Cap Logos": "cap",
    "Caps": "cap",
    "Jersey Logos": "jersey",
    "Home Uniforms": "jersey",
    "Road Uniforms": "jersey",
    "Dark Uniforms": "jersey",
    "Light Uniforms": "jersey",
    "Alternate Uniforms": "jersey",
    "Practice Uniforms": "jersey",
    "Special Event Uniforms": "jersey",
    "Uniform Patches": "patch",
    "Patches": "patch",
    "Memorial Logos": "patch",
    "Anniversary Logos": "anniversary",
    "Special Event Logos": "event",
    "Event Logos": "event",
    "Playoffs Logos": "event",
    "Champion Logos": "event",
}
SKIPPED_CATEGORIES = {
    "Player Logo Pages", "Gear For Sale", "Stadium Logos", "Misc Logos",
    "Unused Logos", "Pocket Schedules", "Programs", "Ticket Stubs",
    "Playing Surfaces", "Concept Logos",
}

# Seed columns: exactly the columns of migrations/001-003 (see docs/database.md).
LEAGUE_COLUMNS = ["id", "name", "abbreviation", "created_at"]
TEAM_COLUMNS = ["id", "league_id", "name", "city", "active_from", "active_to",
                "current_team_id", "slug", "created_at"]
LOGO_COLUMNS = ["id", "team_id", "type", "season_start", "season_end", "image_path",
                "width", "height", "file_format", "source_url", "attribution",
                "license_notes", "image_hash", "created_at"]
# leagues.id as assigned by migrations/005_seed_leagues.sql (insert order).
LEAGUE_IDS = {"NHL": 1, "NFL": 2, "MLB": 3, "NBA": 4}

# Multi-word places that start team names; other names split after word 1.
MULTIWORD_CITIES = [
    "Los Angeles", "New York", "San Francisco", "San Diego", "San Jose", "San Antonio",
    "St. Louis", "Kansas City", "Tampa Bay", "New Jersey", "New England", "Green Bay",
    "Las Vegas", "Golden State", "Oklahoma City", "New Orleans", "Salt Lake",
    "Fort Wayne", "Tri-Cities", "Bay Area", "Fort Worth", "Santa Clara",
]


def split_city_name(display: str) -> tuple[str | None, str]:
    """Best-effort split of a display name into (city, nickname). Review by hand.

    'Boston Red Sox' -> ('Boston', 'Red Sox'); 'Los Angeles Angels' -> ('Los Angeles', 'Angels')
    'Mighty Ducks of Anaheim' -> ('Anaheim', 'Mighty Ducks'); 'Athletics' -> (None, 'Athletics')
    'Los Angeles Angels of Anaheim' -> ('Los Angeles', 'Angels of Anaheim')
    """
    display = display.strip()
    for c in MULTIWORD_CITIES:
        if display.startswith(c + " "):
            return c, display[len(c) + 1:]
    m = re.match(r"^(.+?) of ([A-Z][\w.\-]+(?: [A-Z][\w.\-]+)?)$", display)
    if m:
        return m.group(2), m.group(1)
    words = display.split()
    if len(words) == 1:
        return None, display
    return words[0], " ".join(words[1:])


def slugify(text: str) -> str:
    text = text.lower().replace("&", "and")
    text = re.sub(r"[éèêë]", "e", text)
    text = re.sub(r"[^a-z0-9]+", "-", text)
    return text.strip("-")


def now_sqlite() -> str:
    """UTC timestamp in SQLite datetime('now') format."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


# --------------------------------------------------------------------------- #
# Polite, cached fetcher
# --------------------------------------------------------------------------- #
class RobotsRules:
    def __init__(self, text: str):
        self.disallow: list[re.Pattern] = []
        applies = False
        for raw in text.splitlines():
            line = raw.split("#", 1)[0].strip()
            if not line or ":" not in line:
                continue
            key, val = (p.strip() for p in line.split(":", 1))
            key = key.lower()
            if key == "user-agent":
                applies = val == "*" or val.lower().startswith("capstudiologocollector")
            elif key == "disallow" and applies and val:
                pat = re.escape(val).replace(r"\*", ".*")
                if pat.endswith(r"\$"):
                    pat = pat[:-2] + "$"
                self.disallow.append(re.compile(pat))

    def allowed(self, url: str) -> bool:
        p = urlparse(url)
        path = p.path + (("?" + p.query) if p.query else "")
        return not any(r.match(path) for r in self.disallow)


class Fetcher:
    def __init__(self, cache_dir: Path, min_delay: float, max_delay: float, log):
        self.cache_dir = cache_dir
        (cache_dir / "http").mkdir(parents=True, exist_ok=True)
        self.min_delay, self.max_delay = min_delay, max_delay
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self.last_request = 0.0
        self.network_requests = 0
        self.log = log
        self.robots: dict[str, RobotsRules | None] = {}

    def _paths(self, url: str) -> tuple[Path, Path]:
        key = hashlib.sha256(url.encode()).hexdigest()
        d = self.cache_dir / "http" / key[:2]
        return d / f"{key}.body", d / f"{key}.json"

    def forget(self, url: str):
        """Drop a cached response (used by --retry-failed)."""
        for p in self._paths(url):
            p.unlink(missing_ok=True)

    def _wait(self):
        delay = random.uniform(self.min_delay, self.max_delay)
        elapsed = time.monotonic() - self.last_request
        if elapsed < delay:
            time.sleep(delay - elapsed)

    def _robots_for(self, url: str) -> RobotsRules | None:
        host = urlparse(url).netloc
        if host not in self.robots:
            meta = self.get(f"https://{host}/robots.txt", check_robots=False, ok_statuses=None)
            body = meta["body"] if meta and meta["status"] == 200 else b""
            self.robots[host] = RobotsRules(body.decode("utf-8", "replace")) if body else None
        return self.robots[host]

    def get(self, url: str, check_robots: bool = True, ok_statuses=(200,)) -> dict | None:
        """Return {'status','url','content_type','body'} from cache or network."""
        if check_robots:
            rules = self._robots_for(url)
            if rules and not rules.allowed(url):
                raise PermissionError(f"robots.txt disallows {url}")
        body_p, meta_p = self._paths(url)
        if meta_p.exists():
            meta = json.loads(meta_p.read_text())
            meta["body"] = body_p.read_bytes() if body_p.exists() else b""
            return meta
        backoff = 30.0
        for attempt in range(4):
            self._wait()
            self.last_request = time.monotonic()
            self.network_requests += 1
            try:
                r = self.session.get(url, timeout=30, allow_redirects=True)
            except requests.RequestException as e:
                self.log(f"  network error {e!r} on {url}; retry in {backoff:.0f}s")
                time.sleep(backoff); backoff *= 2
                continue
            if r.status_code in (429, 500, 502, 503, 504):
                try:
                    wait = float(r.headers.get("Retry-After") or backoff)
                except ValueError:  # HTTP-date form
                    wait = backoff
                self.log(f"  HTTP {r.status_code} on {url}; backing off {wait:.0f}s")
                time.sleep(wait); backoff *= 2
                continue
            meta = {"status": r.status_code, "url": r.url,
                    "content_type": r.headers.get("Content-Type", ""),
                    "fetched_at": now_iso()}
            if r.status_code not in CACHEABLE_STATUSES:
                # e.g. 403: do not cache, so a later run can try again.
                self.log(f"  HTTP {r.status_code} on {url} (not cached)")
                meta["body"] = r.content
                return meta
            body_p.parent.mkdir(parents=True, exist_ok=True)
            body_p.write_bytes(r.content)
            meta_p.write_text(json.dumps(meta))
            meta["body"] = r.content
            return meta
        return None


# --------------------------------------------------------------------------- #
# Parsing
# --------------------------------------------------------------------------- #
@dataclass
class TeamRef:
    site_team_id: str
    name: str
    url: str
    years: str
    is_current: bool


@dataclass
class LogoRef:
    source_logo_id: str
    view_url: str
    category: str
    type: str
    team_name: str
    season_start: int | None
    season_end: int | None
    season_label: str


def parse_league(html: str) -> list[TeamRef]:
    soup = BeautifulSoup(html, "html.parser")
    teams: list[TeamRef] = []
    section = ""
    for el in soup.find_all(["h2", "h3", "a"]):
        if el.name != "a":
            section = el.get_text(" ", strip=True)
            continue
        m = re.match(r"^/logos/list_by_team/(\d+)/", el.get("href", ""))
        if not m:
            continue
        if "League Related" in section or "Player" in section:
            continue
        if "Team Logos" not in section and "Past" not in section:
            continue
        spans = [s.get_text(strip=True) for s in el.find_all("span")]
        if len(spans) < 2:
            continue
        name, years = spans[0], spans[1]
        teams.append(TeamRef(m.group(1), name, urljoin(BASE, el["href"]), years,
                             is_current=years.endswith("Pres")))
    seen, out = set(), []
    for t in teams:
        if t.site_team_id not in seen:
            seen.add(t.site_team_id); out.append(t)
    return out


def parse_season_label(label: str) -> tuple[int | None, int | None]:
    """Season label -> (start_year, end_year) using the season START year.

    "1961 - 1964" -> (1961, 1964); "1993/94 - 1998/99" -> (1993, 1998);
    "2011" -> (2011, 2011); "2005 - Pres" -> (2005, None).
    Split seasons (NHL/NBA "1993/94") use their first year, which matches the
    schema convention "season_start 2024 = the 2024-25 season".
    """
    m = re.match(r"^\s*(\d{4})(?:/\d{2,4})?(?:\s*-\s*(?:(\d{4})(?:/\d{2,4})?|(Pres)))?\s*$", label or "")
    if not m:
        return None, None
    start = int(m.group(1))
    if m.group(3):
        return start, None
    return start, int(m.group(2) or m.group(1))


TITLE_RANGE = re.compile(r"\((\d{4})(?:\s*-\s*(\d{4}|Pres))?\)\s*$")


def parse_team(html: str, page_team_name: str) -> tuple[list[LogoRef], list[str]]:
    soup = BeautifulSoup(html, "html.parser")
    logos: list[LogoRef] = []
    unknown: set[str] = set()
    category = None
    for el in soup.find_all(["h2", "h3", "a"]):
        if el.name != "a":
            text = el.get_text(" ", strip=True)
            text = re.sub(r"\s+History$", "", text)
            if text.startswith(page_team_name):
                text = text[len(page_team_name):].strip()
            category = text
            continue
        href = el.get("href", "")
        m = re.match(r"^/logos/view/([A-Za-z0-9]+)/[^/]+/\d{4}/[^/]+$", href)
        if not m or category is None:
            continue
        if category not in CATEGORY_TYPES:
            if category not in SKIPPED_CATEGORIES:
                unknown.add(category)
            continue
        ct = el.select_one(".card-text")
        spans = [s.get_text(strip=True) for s in ct.find_all("span")] if ct else []
        team_name = spans[0] if spans else page_team_name
        label = spans[1] if len(spans) > 1 else ""
        start, end = parse_season_label(label)
        if start is None:
            tm = TITLE_RANGE.search(el.get("title", ""))
            if tm:
                start = int(tm.group(1))
                end = None if tm.group(2) == "Pres" else int(tm.group(2) or tm.group(1))
        logos.append(LogoRef(m.group(1), urljoin(BASE, href), category,
                             CATEGORY_TYPES[category], team_name, start, end, label))
    # The same logo can be listed in two sections; keep the first occurrence.
    seen, out = set(), []
    for lg in logos:
        if lg.source_logo_id not in seen:
            seen.add(lg.source_logo_id); out.append(lg)
    return out, sorted(unknown)


def parse_view(html: str) -> dict:
    soup = BeautifulSoup(html, "html.parser")
    def meta(prop):
        t = soup.find("meta", attrs={"property": prop})
        return t.get("content") if t else None
    return {"image_url": meta("og:image"),
            "width": meta("og:image:width"), "height": meta("og:image:height")}


# --------------------------------------------------------------------------- #
# Image helpers
# --------------------------------------------------------------------------- #
def dhash(img: Image.Image, size: int = 8) -> str:
    g = img.convert("RGBA")
    bg = Image.new("RGBA", g.size, (255, 255, 255, 255))
    g = Image.alpha_composite(bg, g).convert("L").resize((size + 1, size), Image.LANCZOS)
    px = list(g.tobytes())
    bits = 0
    for r in range(size):
        for c in range(size):
            bits = (bits << 1) | (px[r * (size + 1) + c] > px[r * (size + 1) + c + 1])
    return f"{bits:0{size * size // 4}x}"


FORMAT_EXT = {"PNG": "png", "GIF": "gif", "JPEG": "jpg", "WEBP": "webp", "SVG": "svg"}
ALLOWED_FORMATS = {"png", "svg", "gif", "jpg", "jpeg", "webp"}   # logos.file_format CHECK (003)
CACHEABLE_STATUSES = (200, 404, 410)


# --------------------------------------------------------------------------- #
# Collector
# --------------------------------------------------------------------------- #
class Collector:
    """Keeps a rich provenance log (resume source) and renders seed files whose
    columns match migrations/001-003 exactly."""

    def __init__(self, args):
        self.out_root = Path(args.output_root).resolve()
        self.seed_dir = Path(args.seed_dir).resolve()
        self.state_dir = self.seed_dir / "collector"
        self.cache_dir = Path(args.cache_dir).resolve()
        self.path_prefix = args.image_path_prefix.rstrip("/")
        for d in (self.out_root, self.state_dir, self.cache_dir):
            d.mkdir(parents=True, exist_ok=True)
        self.log_file = open(self.cache_dir / "collector.log", "a")
        self.fetch = Fetcher(self.cache_dir, args.min_delay, args.max_delay, self.log)
        self.records_path = self.state_dir / "logos-provenance.jsonl"
        self.events_path = self.state_dir / "events.jsonl"
        self.teams_path = self.state_dir / "teams-state.json"
        self.records: dict[str, dict] = {}       # source_logo_id -> provenance record
        self.teams: dict[str, dict] = {}         # "MLB:slug" -> team state
        self.done_events: dict[str, dict] = {}
        self.by_hash: dict[str, dict] = {}       # image_hash -> first record with it
        self.taken_paths: set[str] = set()
        self.next_logo_id = 0
        self.skip_types = set(args.skip_type or [])
        self.max_dimension = args.max_dimension
        self.webp_quality = args.webp_quality
        self.dedupe = args.dedupe
        self._load()

    def log(self, msg: str):
        line = f"[{datetime.now().strftime('%H:%M:%S')}] {msg}"
        print(line, flush=True)
        self.log_file.write(line + "\n"); self.log_file.flush()

    def _load(self):
        if self.records_path.exists():
            for line in self.records_path.read_text().splitlines():
                if line.strip():
                    self._index(json.loads(line))
        if self.teams_path.exists():
            for t in json.loads(self.teams_path.read_text()):
                self.teams[f"{t['league']}:{t['slug']}"] = t
        if self.events_path.exists():
            for line in self.events_path.read_text().splitlines():
                if line.strip():
                    e = json.loads(line); self.done_events[e["source_logo_id"]] = e

    def _index(self, r: dict):
        self.records[r["source_logo_id"]] = r
        self.by_hash.setdefault(r["image_hash"], r)
        self.taken_paths.add(r["image_path"])
        self.next_logo_id = max(self.next_logo_id, r["id"])

    def _event(self, logo_id: str, status: str, **extra):
        e = {"source_logo_id": logo_id, "status": status, "at": now_iso(), **extra}
        self.done_events[logo_id] = e
        with open(self.events_path, "a") as f:
            f.write(json.dumps(e) + "\n")

    # -- teams -------------------------------------------------------------- #
    def league_teams(self, league: str) -> list[TeamRef]:
        _, path = LEAGUES[league]
        r = self.fetch.get(urljoin(BASE, path))
        if not r or r["status"] != 200:
            raise RuntimeError(f"could not load {league} league page")
        return parse_league(r["body"].decode("utf-8", "replace"))

    def _team_row(self, league, display_name, franchise_slug, site_team_id=None, years=None):
        slug = slugify(display_name)
        key = f"{league}:{slug}"
        row = self.teams.get(key)
        if row is None:
            city, name = split_city_name(display_name)
            row = {"id": max((t["id"] for t in self.teams.values()), default=0) + 1,
                   "league": league, "slug": slug, "display_name": display_name,
                   "city": city, "name": name, "franchise_slug": franchise_slug,
                   "site_team_id": None, "listed_from": None, "listed_to": None,
                   "listed_current": False}
            self.teams[key] = row
        if site_team_id:
            row["site_team_id"] = site_team_id
        if years:
            start, end = parse_season_label(years)
            row["listed_from"], row["listed_to"] = start, end
            row["listed_current"] = end is None
        self._save_teams()
        return row

    def _save_teams(self):
        tmp = self.teams_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(sorted(self.teams.values(), key=lambda t: t["id"]), indent=2) + "\n")
        tmp.replace(self.teams_path)

    # -- one team ----------------------------------------------------------- #
    def collect_team(self, league: str, team: TeamRef):
        self.log(f"== {league} {team.name} ({team.url})")
        franchise_slug = slugify(team.name)
        self._team_row(league, team.name, franchise_slug, team.site_team_id, team.years)
        try:
            r = self.fetch.get(team.url)
        except Exception as e:
            self.log(f"  FAILED team page {team.url}: {e!r}")
            return
        if not r or r["status"] != 200:
            self.log(f"  FAILED team page status={r and r['status']}")
            return
        logos, unknown = parse_team(r["body"].decode("utf-8", "replace"), team.name)
        if unknown:
            self.log(f"  skipped unmapped categories: {unknown}")
        self.log(f"  {len(logos)} logos in collected categories")
        for i, lg in enumerate(logos, 1):
            if lg.source_logo_id in self.records or lg.source_logo_id in self.done_events:
                continue
            if lg.type in self.skip_types:
                continue
            try:
                self.collect_logo(league, franchise_slug, lg)
            except PermissionError as e:
                self._event(lg.source_logo_id, "robots_disallowed", url=lg.view_url, error=str(e))
            except Exception as e:  # keep going; record the failure
                self.log(f"  FAILED {lg.view_url}: {e!r}")
                self._event(lg.source_logo_id, "failed", url=lg.view_url, error=repr(e))
            if i % 10 == 0:
                self.log(f"  progress {i}/{len(logos)} (network requests so far: {self.fetch.network_requests})")
        self.write_seeds()

    def collect_logo(self, league: str, franchise_slug: str, lg: LogoRef):
        # A combined name like "Anaheim Angels / Los Angeles Angels of Anaheim"
        # is filed under the name in use when the logo was introduced.
        primary_name = lg.team_name.split(" / ")[0].strip()
        team = self._team_row(league, primary_name, franchise_slug)
        v = self.fetch.get(lg.view_url)
        if not v or v["status"] != 200:
            raise RuntimeError(f"view page status {v and v['status']}")
        info = parse_view(v["body"].decode("utf-8", "replace"))
        if not info["image_url"]:
            raise RuntimeError("no og:image on view page")
        img_r = self.fetch.get(info["image_url"])
        if not img_r or img_r["status"] != 200 or not img_r["body"]:
            raise RuntimeError(f"image status {img_r and img_r['status']}")
        data, fmt, w, h, phash = self._prepare_image(img_r["body"], info)
        ext = FORMAT_EXT.get(fmt or "", Path(urlparse(info["image_url"]).path).suffix.lstrip(".").lower())
        if ext not in ALLOWED_FORMATS:
            raise RuntimeError(f"unsupported image format {fmt or ext!r} (logos.file_format CHECK)")
        sha = hashlib.sha256(data).hexdigest()
        canonical = self.by_hash.get(sha)
        if canonical:
            # Same bytes already on disk: never drop the logo record, point it at
            # the existing file and mark it as sharing that image.
            image_path = canonical["image_path"]
            self.log(f"  reuses image {image_path}: {lg.view_url}")
        else:
            start = str(lg.season_start) if lg.season_start else "unknown"
            end = str(lg.season_end) if lg.season_end else "present"
            rel_dir = f"{league.lower()}/{team['slug']}"
            base = f"{lg.type}-{start}-{end}"
            n, name = 1, f"{base}.{ext}"
            while f"{self.path_prefix}/{rel_dir}/{name}" in self.taken_paths:
                n += 1; name = f"{base}-{n}.{ext}"
            dest = self.out_root / rel_dir / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            image_path = f"{self.path_prefix}/{rel_dir}/{name}"
        self.next_logo_id += 1
        rec = {
            "id": self.next_logo_id,
            "source_logo_id": lg.source_logo_id, "league": league,
            "team_slug": team["slug"], "team_display_name": primary_name,
            "card_team_name": lg.team_name, "franchise_slug": franchise_slug,
            "type": lg.type, "source_category": lg.category,
            "season_start": lg.season_start, "season_end": lg.season_end,
            "season_label": lg.season_label,
            "image_path": image_path,
            "width": int(w) if w else None, "height": int(h) if h else None,
            "file_format": ext, "file_size": len(data),
            "image_hash": sha, "perceptual_hash": phash,
            "shares_image_with": canonical["source_logo_id"] if canonical else None,
            "source_url": v["url"], "image_url": info["image_url"],
            "attribution": ATTRIBUTION, "license_notes": LICENSE_NOTES,
            "created_at": now_sqlite(),
        }
        self._index(rec)
        with open(self.records_path, "a") as f:
            f.write(json.dumps(rec) + "\n")
        self._event(lg.source_logo_id, "saved_shared_image" if canonical else "saved", path=image_path)

    def _prepare_image(self, data: bytes, info: dict):
        """Return (bytes_to_store, format, width, height, dhash). With
        --max-dimension, raster images larger than that are downscaled and
        stored as WebP (lossless for GIF/PNG palettes is not guaranteed)."""
        try:
            im = Image.open(io.BytesIO(data)); im.load()
        except (UnidentifiedImageError, OSError):
            fmt = "SVG" if data.lstrip()[:5] in (b"<?xml", b"<svg ") else None
            return data, fmt, info["width"], info["height"], None
        fmt, (w, h) = im.format, im.size
        phash = dhash(im)
        if self.max_dimension and max(w, h) > self.max_dimension:
            im = im.convert("RGBA")
            im.thumbnail((self.max_dimension, self.max_dimension), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, "WEBP", quality=self.webp_quality, method=6)
            return buf.getvalue(), "WEBP", im.size[0], im.size[1], phash
        return data, fmt, w, h, phash

    # -- seeds (columns exactly as in migrations/001-003) -------------------- #
    def _rows(self):
        now = now_sqlite()
        leagues = [{"id": LEAGUE_IDS[a], "name": LEAGUE_NAMES[a], "abbreviation": a, "created_at": now}
                   for a in sorted(LEAGUE_IDS, key=LEAGUE_IDS.get)]
        by_slug = {(t["league"], t["slug"]): t for t in self.teams.values()}
        span: dict[tuple, list] = {}
        for r in self.records.values():
            span.setdefault((r["league"], r["team_slug"]), []).append(r)
        teams = []
        for t in sorted(self.teams.values(), key=lambda t: t["id"]):
            recs = span.get((t["league"], t["slug"]), [])
            starts = [r["season_start"] for r in recs if r["season_start"]]
            ends = [r["season_end"] for r in recs]
            years = starts + [e for e in ends if e]
            if t["listed_from"]:      # listed on the league page: trust its range
                active_from = min([t["listed_from"], *starts])
                active_to = t["listed_to"]
            else:                     # earlier identity: derive from its logos (approximate)
                active_from = min(starts, default=None)
                active_to = max(years, default=None)
            current = by_slug.get((t["league"], t["franchise_slug"]))
            teams.append({
                "id": t["id"], "league_id": LEAGUE_IDS[t["league"]], "name": t["name"],
                "city": t["city"], "active_from": active_from, "active_to": active_to,
                "current_team_id": current["id"] if current and current["id"] != t["id"] else None,
                "slug": t["slug"], "created_at": now,
            })
        logos = []
        for r in sorted(self.records.values(), key=lambda r: r["id"]):
            t = by_slug[(r["league"], r["team_slug"])]
            logos.append({
                "id": r["id"], "team_id": t["id"], "type": r["type"],
                "season_start": r["season_start"], "season_end": r["season_end"],
                "image_path": r["image_path"], "width": r["width"], "height": r["height"],
                "file_format": r["file_format"], "source_url": r["source_url"],
                "attribution": r["attribution"], "license_notes": r["license_notes"],
                "image_hash": r["image_hash"], "created_at": r["created_at"],
            })
        return leagues, teams, logos

    def write_seeds(self):
        leagues, teams, logos = self._rows()
        # --dedupe per-season: one row per site listing; rows that reuse an image
        #   share image_path/image_hash (needs logos.image_hash NOT unique).
        # --dedupe keep-one (default): one row per image_hash, season range widened
        #   to cover every listing of that image (fits image_hash UNIQUE as merged).
        if self.dedupe == "keep-one":
            logos = collapse_by_hash(logos)
        for name, rows, cols in (("leagues", leagues, LEAGUE_COLUMNS),
                                 ("teams", teams, TEAM_COLUMNS),
                                 ("logos", logos, LOGO_COLUMNS)):
            (self.seed_dir / f"{name}.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n")
            with open(self.seed_dir / f"{name}.csv", "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=cols); w.writeheader()
                w.writerows(rows)
        # Report of records that share an image with an earlier record.
        groups: dict[str, list] = {}
        for r in self.records.values():
            groups.setdefault(r["image_hash"], []).append(r)
        with open(self.state_dir / "shared-images.csv", "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["logo_id", "canonical_logo_id", "group_size", "image_path", "team_slug",
                        "type", "source_category", "season_start", "season_end", "source_url"])
            for rs in groups.values():
                if len(rs) < 2:
                    continue
                rs.sort(key=lambda r: r["id"])
                for r in rs:
                    w.writerow([r["id"], rs[0]["id"], len(rs), r["image_path"], r["team_slug"], r["type"],
                                r["source_category"], r["season_start"], r["season_end"], r["source_url"]])

    def report(self):
        from collections import Counter
        c = Counter((r["league"], r["type"]) for r in self.records.values())
        st = Counter(e["status"] for e in self.done_events.values())
        _, _, rows = self._rows()
        for mode, rs in (("per-season", rows), ("keep-one", collapse_by_hash(rows))):
            tc = Counter(r["type"] for r in rs)
            self.log(f"Seed rows with --dedupe {mode}: {len(rs)} ({', '.join(f'{k}={v}' for k, v in sorted(tc.items()))})")
        self.log(f"Seed written with --dedupe {self.dedupe}; image files on disk: {len(self.by_hash)}")
        self.log("Counts by league/type: " + ", ".join(f"{k[0]}/{k[1]}={v}" for k, v in sorted(c.items())))
        self.log(f"Event statuses: {dict(st)}; network requests this run: {self.fetch.network_requests}")
        recs = [r for r in self.records.values() if r.get("perceptual_hash")]
        near = []
        for i, a in enumerate(recs):
            for b in recs[i + 1:]:
                if a["type"] != b["type"] or a["franchise_slug"] != b["franchise_slug"] \
                        or a["image_hash"] == b["image_hash"]:
                    continue
                if bin(int(a["perceptual_hash"], 16) ^ int(b["perceptual_hash"], 16)).count("1") <= 2:
                    near.append((a["image_path"], b["image_path"]))
        (self.state_dir / "near-duplicates.json").write_text(json.dumps(near, indent=2) + "\n")
        self.log(f"Near-duplicate pairs (same franchise and type, dHash distance <= 2; kept, see collector/near-duplicates.json): {len(near)}")


def collapse_by_hash(rows: list[dict]) -> list[dict]:
    """One row per image_hash: keep the first row (lowest id) and widen its
    season range to the earliest start and latest end (NULL end = still in use)
    of every row with that hash."""
    out: dict[str, dict] = {}
    for r in sorted(rows, key=lambda r: r["id"]):
        h = r["image_hash"]
        if h not in out:
            out[h] = dict(r)
            continue
        k = out[h]
        starts = [x for x in (k["season_start"], r["season_start"]) if x is not None]
        k["season_start"] = min(starts) if starts else None
        if k["season_end"] is None or r["season_end"] is None:
            k["season_end"] = None
        else:
            k["season_end"] = max(k["season_end"], r["season_end"])
    return list(out.values())


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--league", action="append", choices=sorted(LEAGUES), required=True,
                    help="league to collect; repeat for several (run one at a time, e.g. MLB first)")
    ap.add_argument("--team", action="append", default=[],
                    help="only these teams: site team id (e.g. 6521) or slug (e.g. los-angeles-angels)")
    ap.add_argument("--limit-teams", type=int, default=0, help="stop after N teams per league (0 = all)")
    ap.add_argument("--list-teams", action="store_true", help="print the league's teams and exit")
    ap.add_argument("--output-root", default=str(REPO_ROOT / "assets" / "logos"))
    ap.add_argument("--seed-dir", default=str(REPO_ROOT / "data" / "seed"),
                    help="seed files (leagues/teams/logos .json + .csv) plus collector/ state")
    ap.add_argument("--cache-dir", default=str(REPO_ROOT / "local-cache" / "logo-collector"))
    ap.add_argument("--image-path-prefix", default="assets/logos",
                    help="prefix for image_path in the seed (repo-relative)")
    ap.add_argument("--min-delay", type=float, default=2.0)
    ap.add_argument("--max-delay", type=float, default=3.0)
    ap.add_argument("--skip-type", action="append", choices=sorted(set(CATEGORY_TYPES.values())),
                    help="do not collect this logos.type (repeatable), e.g. --skip-type event --skip-type anniversary")
    ap.add_argument("--max-dimension", type=int, default=0,
                    help="downscale raster images whose longest side exceeds N px and store them as WebP (0 = keep originals)")
    ap.add_argument("--webp-quality", type=int, default=90)
    ap.add_argument("--dedupe", choices=["keep-one", "per-season"], default="keep-one",
                    help="keep-one (default): one logos row per unique image, season range widened "
                         "(fits UNIQUE image_hash). per-season: one row per site listing, rows share the file")
    ap.add_argument("--retry-failed", action="store_true", help="retry logos recorded as failed")
    args = ap.parse_args(argv)
    if args.min_delay < 2.0 or args.max_delay < args.min_delay:
        ap.error("keep --min-delay >= 2.0 and --max-delay >= --min-delay")

    col = Collector(args)
    if args.retry_failed:
        for k, v in list(col.done_events.items()):
            if v["status"] == "failed":
                col.fetch.forget(v["url"])   # its image is re-resolved from the page
                del col.done_events[k]
    for league in args.league:
        teams = col.league_teams(league)
        if args.list_teams:
            for t in teams:
                print(f"{league}\t{t.site_team_id}\t{slugify(t.name)}\t{t.name}\t{t.years}\t{'current' if t.is_current else 'past'}")
            continue
        if args.team:
            want = set(args.team)
            teams = [t for t in teams if t.site_team_id in want or slugify(t.name) in want]
        if args.limit_teams:
            teams = teams[:args.limit_teams]
        for t in teams:
            col.collect_team(league, t)
    if not args.list_teams:
        col.write_seeds(); col.report()


if __name__ == "__main__":
    sys.exit(main())
