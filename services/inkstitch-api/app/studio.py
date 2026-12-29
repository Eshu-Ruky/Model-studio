"""Machine files for designs saved in the embroidery editor (the one shared with the CLI).

The editor sends a design as its own project and as the stitches it made itself (VP3). Ink/Stitch
sews the project (`document import-design`). If it can't, or the result isn't the size drawn, the
editor's own stitches are used, so a save never fails because of the engine.
"""
from __future__ import annotations

import io
import json
import re
import subprocess
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path

import pyembroidery

from .engine import CliRunner, EngineError, size_mm

# HUS has no writer here, so the editor sends that file itself.
FORMATS = ("dst", "pes", "jef", "exp", "vp3", "xxx", "hus")
MAX_PARTS = 100
# Each part takes the engine seconds to about two minutes; more would outlast the request.
MAX_ENGINE_PARTS = 4
SIZE_TOLERANCE_MM = 2.0
SIZE_TOLERANCE_SHARE = 0.06


class StudioError(ValueError):
    """The upload can't be used; the message is for the person saving."""


@dataclass
class Part:
    """One machine file to make: the design, one of its hoopings, or it with one name."""
    name: str
    vp3: bytes
    project: bytes | None = None
    hus: bytes | None = None


def slug(text: str, fallback: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "-", text).strip("-")[:60] or fallback


def _read(path: Path) -> pyembroidery.EmbPattern:
    pattern = pyembroidery.read(str(path))
    if pattern is None or not any(s[2] & 0xFF == pyembroidery.STITCH for s in pattern.stitches):
        raise StudioError("There are no stitches in this design.")
    return pattern


def _same_size(got: tuple[float, float], want: tuple[float, float]) -> bool:
    return all(abs(g - w) <= max(SIZE_TOLERANCE_MM, SIZE_TOLERANCE_SHARE * w) for g, w in zip(got, want))


def _sew(work: Path, part: Part, fmt: str, want: tuple[float, float]) -> bytes:
    """The part sewn by Ink/Stitch."""
    design, proj, out = work / "design.tatami.json", str(work / "p.inkstitch-cli.json"), work / f"engine.{fmt}"
    design.write_bytes(part.project)
    cli = CliRunner(work)
    cli.run("document import-design", ["document", "import-design", "--project", proj, "--design", str(design),
                                       "--svg-out", str(work / "design.svg")])
    cli.run("export file", ["export", "file", "--project", proj, "--format", fmt, "--out", str(out)])
    if not _same_size(size_mm(_read(out)), want):
        raise EngineError("the sewn design is not the size drawn")
    return out.read_bytes()


def make_file(part: Part, fmt: str, engine: bool = True) -> tuple[bytes, str]:
    """(machine file, who made its stitches: "engine" or "editor")."""
    with tempfile.TemporaryDirectory(prefix="capstudio-save-") as td:
        work = Path(td)
        source = work / "editor.vp3"
        source.write_bytes(part.vp3)
        try:
            pattern = _read(source)
        except StudioError:
            raise
        except Exception as exc:  # noqa: BLE001 - pyembroidery raises many kinds on a broken file
            raise StudioError("This design could not be read.") from exc
        if fmt == "hus":
            if not part.hus:
                raise StudioError("The HUS file is missing.")
            return part.hus, "editor"
        if engine and part.project:
            try:
                return _sew(work, part, fmt, size_mm(pattern)), "engine"
            except Exception as exc:  # noqa: BLE001 - whatever went wrong, the editor's stitches are there
                print(f"studio save: kept the editor's stitches: {exc}", flush=True)
        out = work / f"editor-out.{fmt}"
        pyembroidery.write(pattern, str(out))
        return out.read_bytes(), "editor"


def save(parts: list[Part], fmt: str, stem: str) -> tuple[bytes, str, str]:
    """(bytes, file name, who made the stitches). Several parts come as a zip."""
    if fmt not in FORMATS:
        raise StudioError(f"Unknown format: {fmt}")
    if not 0 < len(parts) <= MAX_PARTS:
        raise StudioError(f"Between 1 and {MAX_PARTS} files can be saved at once.")
    engine = len(parts) <= MAX_ENGINE_PARTS
    made = [make_file(p, fmt, engine) for p in parts]
    by = "engine" if all(b == "engine" for _, b in made) else "editor" if all(b == "editor" for _, b in made) else "both"
    if len(parts) == 1:
        return made[0][0], f"{stem}.{fmt}", by
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for i, (part, (data, _)) in enumerate(zip(parts, made), start=1):
            z.writestr(f"{stem}-{i:02d}-{slug(part.name, 'part')}.{fmt}", data)
    return buf.getvalue(), f"{stem}-{fmt}.zip", by


def _threads(path: Path) -> list[dict]:
    """The sewn thread by colour, in 0.1 mm: [{color, runs: [[x, y, x, y, ...]]}]. A run ends where
    the needle moves without sewing."""
    pattern = pyembroidery.read(str(path))
    colors = [t.hex_color() for t in pattern.threadlist]
    blocks, run, at = [{"color": colors[0] if colors else "#888888", "runs": []}], [], None
    for x, y, command in pattern.stitches:
        command &= 0xFF
        if command == pyembroidery.STITCH:
            if not run and at:
                run += at
            run += [round(x, 1), round(y, 1)]
            continue
        if len(run) > 2:
            blocks[-1]["runs"].append(run)
        run, at = [], [round(x, 1), round(y, 1)] if command == pyembroidery.JUMP else None
        if command == pyembroidery.COLOR_CHANGE:
            blocks.append({"color": colors[len(blocks)] if len(blocks) < len(colors) else "#888888", "runs": []})
    if len(run) > 2:
        blocks[-1]["runs"].append(run)
    return [b for b in blocks if b["runs"]]


def sew_steps(project: bytes):
    """Sew a design with Ink/Stitch to show it, saying what is going on: yields {"stage": ...} and at
    last {"sewn": {"blocks": [...]}} or {"error": ...}. The elements are the ones a saved file sews."""
    with tempfile.TemporaryDirectory(prefix="capstudio-sew-") as td:
        work = Path(td)
        proj, out = str(work / "p.inkstitch-cli.json"), work / "sewn.csv"
        design = work / "design.tatami.json"
        design.write_bytes(project)
        cli = CliRunner(work)
        try:
            yield {"stage": "shapes"}
            cli.run("document import-design", ["document", "import-design", "--project", proj, "--design", str(design),
                                               "--svg-out", str(work / "design.svg")])
            yield {"stage": "sewing"}
            cli.run("export file", ["export", "file", "--project", proj, "--format", "csv", "--out", str(out)])
            yield {"stage": "checking"}
            blocks = _threads(out)
            if not blocks:
                raise EngineError("no stitches")
            yield {"sewn": {"blocks": blocks}}
        except subprocess.TimeoutExpired:
            yield {"error": "This design is too detailed: Ink/Stitch took longer than two minutes."}
        except Exception as exc:  # noqa: BLE001 - the answer has begun, so the failure goes in it
            print(f"studio sew: {exc}", flush=True)
            yield {"error": "Ink/Stitch could not sew this design."}


def check_project(data: bytes) -> bytes:
    try:
        ok = json.loads(data).get("format") == "tatami-project"
    except (ValueError, AttributeError):
        ok = False
    if not ok:
        raise StudioError("This design could not be read.")
    return data
