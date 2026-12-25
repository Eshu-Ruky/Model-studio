#!/usr/bin/env python3
"""Pre-convert all active MLB, NBA, and NHL teams' current primary & cap logos to crisp sidecar SVGs.

Reads dist/data/logo-catalog.json (read-only), leaves all original lossless PNG/GIF/JPG files
under assets/logos/ completely untouched, and writes embroidery-ready Bezier SVGs to
assets/logos-svg/<same-relative-path>.svg using visioncortex/vtracer.
"""
from __future__ import annotations

import argparse
import collections
import io
import json
import os
import re
import sys
from pathlib import Path

import vtracer
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = REPO_ROOT / "dist" / "data" / "logo-catalog.json"
SVG_ROOT = REPO_ROOT / "assets" / "logos-svg"


def strip_solid_card_background(img: Image.Image) -> Image.Image:
    """Remove opaque rectangular background cards (like SportsLogos cap-logo cards) cleanly."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    if w < 12 or h < 12:
        return rgba
    px = rgba.load()

    # Check if outer border is mostly opaque; if transparent already, keep as-is
    border_pts = [(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)]
    border_pts += [(0, y) for y in range(1, h - 1)] + [(w - 1, y) for y in range(1, h - 1)]
    opaque_border = sum(1 for x, y in border_pts if px[x, y][3] > 200)
    if opaque_border < len(border_pts) * 0.85:
        return rgba

    # Sample the 4 corners to find the dominant card background colour
    corners = [px[1, 1], px[w - 2, 1], px[1, h - 2], px[w - 2, h - 2]]
    ref = corners[0]
    if sum(1 for c in corners if abs(c[0] - ref[0]) + abs(c[1] - ref[1]) + abs(c[2] - ref[2]) < 45) < 3:
        return rgba

    visited = bytearray(w * h)
    q = collections.deque()
    for x, y in border_pts:
        c = px[x, y]
        if abs(c[0] - ref[0]) + abs(c[1] - ref[1]) + abs(c[2] - ref[2]) < 55:
            idx = y * w + x
            if not visited[idx]:
                visited[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    c = px[nx, ny]
                    if c[3] < 20 or abs(c[0] - ref[0]) + abs(c[1] - ref[1]) + abs(c[2] - ref[2]) < 55:
                        visited[idx] = 1
                        q.append((nx, ny))
    return rgba


def vectorize_image_file(src_path: Path) -> str:
    """Convert a raster logo file to a clean, tight-viewBox Bezier SVG string."""
    with Image.open(src_path) as im:
        rgba = strip_solid_card_background(im)

    # Trim transparent margins with small 4px padding
    bbox = rgba.getbbox()
    if bbox:
        x0, y0, x1, y1 = bbox
        pad = 4
        crop = rgba.crop((x0, y0, x1, y1))
        out_im = Image.new("RGBA", (crop.width + pad * 2, crop.height + pad * 2), (0, 0, 0, 0))
        out_im.paste(crop, (pad, pad))
        rgba = out_im

    # Upscale tiny legacy GIFs (<256px) smoothly before spline fitting so curves aren't stair-stepped
    max_dim = max(rgba.size)
    if max_dim < 256:
        scale = 384 / max(1, max_dim)
        rgba = rgba.resize((max(16, int(rgba.width * scale)), max(16, int(rgba.height * scale))), Image.Resampling.LANCZOS)
    elif max_dim > 1024:
        scale = 1024 / max_dim
        rgba = rgba.resize((int(rgba.width * scale), int(rgba.height * scale)), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    rgba.save(buf, format="PNG")
    if hasattr(vtracer, "Config") and hasattr(vtracer, "convert_bytes"):
        cfg = vtracer.Config(
            mode="spline",
            hierarchical="stacked",
            filter_speckle=10,
            color_precision=6,
            layer_difference=24,
            corner_threshold=55,
            length_threshold=4.0,
            max_iterations=10,
            splice_threshold=45,
            path_precision=2,
            simplify=True,
            optimize=True,
        )
        svg_str = vtracer.convert_bytes(buf.getvalue(), cfg)
    else:
        svg_str = vtracer.convert_raw_image_to_svg(
            buf.getvalue(),
            img_format="png",
            colormode="color",
            hierarchical="stacked",
            mode="spline",
            filter_speckle=10,
            color_precision=6,
            layer_difference=24,
            corner_threshold=55,
            length_threshold=4.0,
            max_iterations=10,
            splice_threshold=45,
            path_precision=2,
        )

    # Ensure clean viewBox attribute for responsive scaling in Embroidery Studio & Ink/Stitch
    w, h = rgba.size
    if "viewBox=" not in svg_str:
        svg_str = re.sub(r"<svg\b", f'<svg viewBox="0 0 {w} {h}"', svg_str, count=1)
    return svg_str


def select_current_team_logos(catalog: dict) -> list[dict]:
    """Select all active MLB/NBA/NHL teams' current primary and cap logos."""
    teams = {t["id"]: t for t in catalog["teams"]}
    by_fr: dict[int, list[dict]] = collections.defaultdict(list)
    for logo in catalog["logos"]:
        t = teams.get(logo["team"])
        if not t:
            continue
        by_fr[t["franchise"]].append(logo)

    selected: list[dict] = []
    seen_src: set[str] = set()
    for fr_id, fr_logos in sorted(by_fr.items()):
        fr_team = teams.get(fr_id)
        if not fr_team or fr_team.get("league") not in ("MLB", "NBA", "NHL"):
            continue
        if re.search(r"all[- ]star", fr_team.get("name", ""), re.I):
            continue
        cur = [l for l in fr_logos if l.get("to") is None and l.get("kind") in ("primary", "cap")]
        if not cur:
            # Fallback for active franchises whose latest primary/cap row carries an end year (e.g. Blackhawks, Jets)
            prim = [l for l in fr_logos if l.get("kind") in ("primary", "cap")]
            prim.sort(key=lambda l: (l.get("to") or 9999, l.get("from") or 0), reverse=True)
            cur = prim[:2]
        for l in cur:
            src = l.get("src", "")
            if src and src not in seen_src:
                seen_src.add(src)
                selected.append(l)
    return selected


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--force", action="store_true", help="Re-generate SVGs even if they already exist")
    args = ap.parse_args()

    if not CATALOG_PATH.exists():
        print(f"Missing {CATALOG_PATH}; run `node build.mjs` first.", file=sys.stderr)
        return 1

    catalog = json.loads(CATALOG_PATH.read_text("utf-8"))
    targets = select_current_team_logos(catalog)
    created = skipped = failed = 0
    total_bytes = 0

    for logo in targets:
        rel = logo["src"]
        if not rel.startswith("assets/logos/"):
            continue
        src_path = REPO_ROOT / rel
        if not src_path.exists():
            failed += 1
            continue
        svg_rel = rel[len("assets/logos/"):]
        svg_path = (SVG_ROOT / svg_rel).with_suffix(".svg")
        if svg_path.exists() and not args.force:
            skipped += 1
            total_bytes += svg_path.stat().st_size
            continue
        try:
            svg_text = vectorize_image_file(src_path)
            svg_path.parent.mkdir(parents=True, exist_ok=True)
            svg_path.write_text(svg_text, encoding="utf-8")
            created += 1
            total_bytes += len(svg_text.encode("utf-8"))
        except Exception as exc:
            print(f"WARN: failed {rel}: {exc}", file=sys.stderr)
            failed += 1

    print(
        f"Vectorized current team logos: {created} created, {skipped} skipped, {failed} failed "
        f"(total {len(targets)} targets, {total_bytes / 1048576:.2f} MB)"
    )
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
