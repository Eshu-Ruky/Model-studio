"""Sample designs through the real engine: does a new CLI still sew them right?

Run inside the API's image, with this folder mounted (see README.md, "Sample test"):

    python /smoke/smoke_samples.py [--out DIR] [sample ...]

`render_patch` carries on when a CLI step fails, so a CLI change can quietly turn a puff
patch into a flat one while the API still answers "ok". So this looks past the answer:

- every CLI step of the render must succeed
- the machine files must open and have the asked size
- the stitches in the .dst must cover the artwork and stay out of the open areas
- a puff sample must really have puff columns

Exits 1 when a sample is wrong. Writes a picture per sample: the artwork in grey, the
thread on top.
"""
from __future__ import annotations

import argparse
import base64
import io
import os
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pyembroidery
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

sys.path[:0] = ["/srv/api", str(Path(__file__).resolve().parents[1])]  # image, checkout
from app import engine, redraw  # noqa: E402
from app.fonts import resolve_font_path  # noqa: E402

PX_PER_MM = 20
THREAD_MM = 0.4  # 40 wt
# The four samples measured 99.1-99.9 % and 0.0-0.2 % on CLI 06410ed and a492cbf.
MIN_COVERED = 0.97
MAX_OUTSIDE = 0.02
SIZE_TOLERANCE_MM = 1.5
FORMATS = ["dst", "pes", "jef", "exp"]


@dataclass
class Sample:
    spec: dict
    art: Image.Image  # white where thread belongs, cropped to the artwork
    size_mm: tuple[float, float]


def badge(scale: int, colors: bool = False) -> Image.Image:
    """A 60 x 40 mm badge: a ring with an open middle beside two bars."""
    ring, bar, ground = ("#d22630", "#14213d", (0, 0, 0, 0)) if colors else (255, 255, 0)
    img = Image.new("RGBA" if colors else "L", (60 * scale, 40 * scale), ground)
    d = ImageDraw.Draw(img)
    for draw, fill, *box in ((d.ellipse, ring, 0, 0, 40, 40), (d.ellipse, ground, 10, 10, 30, 30),
                             (d.rectangle, bar, 44, 0, 60, 14), (d.rectangle, bar, 44, 26, 60, 40)):
        draw([v * scale - (i > 1) for i, v in enumerate(box)], fill=fill)
    return img


# drawn at 90 x 60 mm, so that the resize step has something to do
BADGE_SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="90mm" height="60mm" viewBox="0 0 60 40">
<path fill="#d22630" fill-rule="evenodd" d="M20 0A20 20 0 1 1 20 40A20 20 0 1 1 20 0Z
M20 10A10 10 0 1 0 20 30A10 10 0 1 0 20 10Z"/>
<rect fill="#14213d" x="44" y="0" width="16" height="14"/>
<rect fill="#14213d" x="44" y="26" width="16" height="14"/></svg>"""


# What the AI service answers for the badge on a white page: its square canvas, the badge in the middle.
BADGE_REDRAWN = """<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<rect id="background" fill="#ffffff" width="1024" height="1024"/><g transform="translate(0 170.67) scale(17.0667)">
<circle cx="20" cy="20" r="20" fill="#d22630"/><circle cx="20" cy="20" r="10" fill="#ffffff"/>
<rect fill="#14213d" x="44" y="0" width="16" height="14"/><rect fill="#14213d" x="44" y="26" width="16" height="14"/></g></svg>"""


def redrawn_svg(img: Image.Image) -> str:
    """/api/redraw with the AI's answer written down, so that only the graphics card is left out."""
    os.environ["VECTORIZER_URL"], redraw._ask = "http://saved-answer", lambda png: BADGE_REDRAWN
    return redraw.redraw(png_url(img))["svg"]


def png_url(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def lettering(text: str, font_id: str, weight: int | None, **spec) -> Sample:
    with tempfile.TemporaryDirectory() as td:
        path, _ = resolve_font_path(font_id, weight, Path(td))
        if path is None:
            raise SystemExit(f"Font {font_id} is not installed (FONTS_DIR)")
        font = ImageFont.truetype(str(path), 600)
        box = font.getbbox(text)
        art = Image.new("L", (box[2] - box[0], box[3] - box[1]))
        ImageDraw.Draw(art).text((-box[0], -box[1]), text, font=font, fill=255)
        capital = font.getbbox("H")
    art = art.crop(art.getbbox())
    # render_patch makes the capitals 72 % of the patch height
    mm_per_px = spec["height_mm"] * 0.72 / (capital[3] - capital[1])
    return Sample({"text": text, "font_id": font_id, "font_weight": weight, **spec}, art,
                  (art.width * mm_per_px, art.height * mm_per_px))


def samples() -> dict[str, Sample]:
    size = {"width_mm": 60, "height_mm": 40}
    art = badge(PX_PER_MM)
    return {
        "puff_text": lettering("CAP", "archivo-black", None, style="puff", width_mm=100, height_mm=35),
        "flat_text": lettering("Hats", "oswald", 600, style="flat", width_mm=100, height_mm=30),
        "flat_svg": Sample({"svg": BADGE_SVG, "style": "flat", **size}, art, (60, 40)),
        "flat_png": Sample({"png_b64": png_url(badge(10, colors=True)), "style": "flat", **size}, art, (60, 40)),
        # downloaded from the cap page without opening the editor: no pictures, the CLI's own tracer
        "direct_png": Sample({"png_b64": png_url(badge(10, colors=True)), "style": "flat", "preview": False, **size}, art, (60, 40)),
        # the shared AI redraw: its drawing is cleaned and checked by the CLI, then sewn
        "redrawn_png": Sample({"svg": redrawn_svg(badge(10, colors=True)), "redrawn": True, "style": "flat", "preview": False, **size}, art, (60, 40)),
    }


def thread_runs(dst: Path) -> list[list[tuple[float, float]]]:
    """The thread on the fabric, in mm: a run ends at every jump, trim and colour change."""
    runs: list[list[tuple[float, float]]] = [[]]
    for x, y, command in pyembroidery.read(str(dst)).stitches:
        if command & pyembroidery.COMMAND_MASK == pyembroidery.STITCH:
            runs[-1].append((x / 10, y / 10))
        elif runs[-1]:
            runs.append([])
    return [r for r in runs if len(r) > 1]


def compare(art: Image.Image, runs) -> tuple[float, float, tuple[float, float], Image.Image]:
    """(share of the artwork covered, share of thread outside it, size in mm, picture)."""
    pts = np.array([p for r in runs for p in r])
    low, high = pts.min(0), pts.max(0)
    size = high - low
    pad = PX_PER_MM * 2
    canvas = tuple(int(s * PX_PER_MM) + 2 * pad for s in size)
    thread = Image.new("L", canvas)
    draw = ImageDraw.Draw(thread)
    for r in runs:
        draw.line([tuple((np.array(p) - low) * PX_PER_MM + pad) for p in r], fill=255,
                  width=round(THREAD_MM * PX_PER_MM))
    want = Image.new("L", canvas)
    want.paste(art.resize([max(1, int(s * PX_PER_MM)) for s in size]).point(lambda v: 255 * (v > 127)), (pad, pad))
    # half a millimetre either way is pull compensation and needle rounding, not a mistake
    slack = 2 * (PX_PER_MM // 2) + 1
    core = np.array(want.filter(ImageFilter.MinFilter(slack))) > 0
    around = np.array(want.filter(ImageFilter.MaxFilter(slack))) > 0
    sewn = np.array(thread) > 0
    picture = Image.merge("RGB", [ImageChops.lighter(thread, want.point(lambda v: v // 2)),
                                  want.point(lambda v: v // 2), want.point(lambda v: v // 2)])
    return (sewn & core).sum() / max(1, core.sum()), (sewn & ~around).sum() / sewn.sum(), tuple(size), picture


class Recorder(engine.CliRunner):
    """The API's own runner, kept so that its steps can be read after a render."""
    last = threading.local()

    def __init__(self, work: Path):
        # the API allows a step 120 s; a busy test machine must not fail a good design
        super().__init__(work, timeout=600)
        self.last.runner = self


def check(name: str, sample: Sample, out: Path) -> tuple[list[str], str]:
    """(what is wrong, one line of measurements)."""
    start = time.monotonic()
    spec = engine.RenderRequestSpec(formats=FORMATS, **sample.spec)
    try:
        result = engine.render_patch(spec)
    except Exception as e:  # noqa: BLE001 - report it and go on with the other samples
        return [f"{type(e).__name__}: {e}"], "no design"
    wrong = [f"step '{s['step']}' failed (exit {s['exit']})" for s in Recorder.last.runner.steps if s["exit"]]
    wrong += [f"warning: {w}" for w in result["warnings"]]
    for fmt in FORMATS:
        if fmt not in result["files"]:
            wrong.append(f"no .{fmt} file")
            continue
        path = out / f"{name}.{fmt}"
        path.write_bytes(base64.b64decode(result["files"][fmt]))
        if not pyembroidery.read(str(path)).stitches:
            wrong.append(f"the .{fmt} file is empty")
    if spec.preview:
        (out / f"{name}-preview.png").write_bytes(base64.b64decode(result["preview_png"].split(",", 1)[1]))
    if spec.style == "puff" and not result["stats"]["puff_columns"]:
        wrong.append("no puff columns")
    runs = thread_runs(out / f"{name}.dst") if "dst" in result["files"] else []
    if not runs:
        return wrong + ["no stitches"], "no stitches"
    covered, outside, size, picture = compare(sample.art, runs)
    picture.save(out / f"{name}-stitches.png")
    if any(abs(got - want) > SIZE_TOLERANCE_MM for got, want in zip(size, sample.size_mm)):
        wrong.append("wrong size, expected {:.1f} x {:.1f} mm".format(*sample.size_mm))
    if covered < MIN_COVERED:
        wrong.append(f"{1 - covered:.1%} of the artwork has no thread")
    if outside > MAX_OUTSIDE:
        wrong.append(f"{outside:.1%} of the thread is outside the artwork")
    line = f"{size[0]:.1f} x {size[1]:.1f} mm, covers {covered:.1%}, outside {outside:.1%}, "
    line += f"{result['stats']['puff_columns']} puff columns, {time.monotonic() - start:.0f} s"
    return wrong, line


def main() -> int:
    known = samples()
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("sample", nargs="*", help=f"default: all of {', '.join(known)}")
    p.add_argument("--out", type=Path, default=Path("smoke-out"))
    p.add_argument("--jobs", type=int, default=1, help="samples at the same time; drawing the preview uses every core")
    a = p.parse_args()
    if unknown := set(a.sample) - set(known):
        p.error(f"no such sample: {', '.join(sorted(unknown))}")
    a.out.mkdir(parents=True, exist_ok=True)
    engine.CliRunner = Recorder
    names = a.sample or list(known)
    failed = 0
    with ThreadPoolExecutor(a.jobs) as pool:
        for name, (wrong, line) in zip(names, pool.map(lambda n: check(n, known[n], a.out), names)):
            print(f"{'FAILED' if wrong else 'ok':7}{name}: {line}", *wrong, sep="\n         ", flush=True)
            failed += bool(wrong)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
