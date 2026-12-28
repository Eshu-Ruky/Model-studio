"""Unit tests for services/inkstitch-api/app/studio.py: saving a design from the embroidery editor."""
from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "inkstitch-api"))
try:
    import pyembroidery
    from app import studio
    DEPS_OK = True
except Exception:
    DEPS_OK = False
try:
    from app.main import app
    from fastapi.testclient import TestClient
    WEB_OK = DEPS_OK
except Exception:
    WEB_OK = False

PROJECT = json.dumps({"format": "tatami-project", "version": 1, "objects": []}).encode()


def stitches(width_mm: float = 30, fmt: str = "vp3") -> bytes:
    p = pyembroidery.EmbPattern()
    p.add_thread("#c02020")
    for i in range(41):
        p.add_stitch_absolute(pyembroidery.STITCH, width_mm * 10 * i / 40, (i % 2) * 200)
    p.end()
    with tempfile.TemporaryDirectory() as td:
        out = Path(td) / f"x.{fmt}"
        pyembroidery.write(p, str(out))
        return out.read_bytes()


def width(data: bytes, fmt: str) -> float:
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / f"x.{fmt}"
        f.write_bytes(data)
        return studio._size_mm(studio._read(f))[0]


class Engine:
    """Stands in for the CLI: `export file` writes a design of the given width, or fails."""
    def __init__(self, width_mm=None):
        self.width_mm, self.calls = width_mm, []

    def __call__(self, work, timeout=120):
        return self

    def run(self, label, args, allow_fail=False):
        self.calls.append(label)
        if self.width_mm is None:
            raise studio.EngineError("no")
        if label == "export file":
            Path(args[args.index("--out") + 1]).write_bytes(stitches(self.width_mm, args[args.index("--format") + 1]))


@unittest.skipUnless(DEPS_OK, "pyembroidery is not installed")
class SaveTest(unittest.TestCase):
    def save(self, engine, parts=None, fmt="dst"):
        with mock.patch.object(studio, "CliRunner", engine):
            return studio.save(parts or [studio.Part("a", stitches(), PROJECT)], fmt, "crest")

    def test_the_engine_sews_the_design(self):
        data, name, by = self.save(Engine(31))
        self.assertEqual((name, by), ("crest.dst", "engine"))
        self.assertAlmostEqual(width(data, "dst"), 31, delta=0.3)

    def test_the_editors_stitches_stand_in_when_the_engine_fails_or_changes_the_size(self):
        for engine in (Engine(), Engine(45)):
            data, _, by = self.save(engine)
            self.assertEqual(by, "editor")
            self.assertAlmostEqual(width(data, "dst"), 30, delta=0.3)

    def test_names_come_as_a_zip_with_one_file_each(self):
        parts = [studio.Part(n, stitches(), PROJECT) for n in ("Al/ex", "Sam")]
        data, name, _ = self.save(Engine(30), parts, "pes")
        self.assertEqual(name, "crest-pes.zip")
        self.assertEqual(zipfile.ZipFile(io.BytesIO(data)).namelist(), ["crest-01-Al-ex.pes", "crest-02-Sam.pes"])

    def test_a_long_list_does_not_wait_for_the_engine(self):
        engine = Engine(30)
        _, _, by = self.save(engine, [studio.Part(str(i), stitches(), PROJECT) for i in range(studio.MAX_ENGINE_PARTS + 1)])
        self.assertEqual((by, engine.calls), ("editor", []))

    def test_hus_is_the_editors_file(self):
        part = studio.Part("a", stitches(), PROJECT, b"hus bytes")
        self.assertEqual(self.save(Engine(30), [part], "hus"), (b"hus bytes", "crest.hus", "editor"))

    def test_bad_uploads_are_refused(self):
        with self.assertRaises(studio.StudioError):
            self.save(Engine(30), [studio.Part("a", b"not stitches")])
        with self.assertRaises(studio.StudioError):
            self.save(Engine(30), fmt="exe")
        with self.assertRaises(studio.StudioError):
            studio.check_project(b'{"format": "other"}')


@unittest.skipUnless(WEB_OK, "FastAPI or its test client is not installed")
class RouteTest(unittest.TestCase):
    def test_a_save_answers_with_the_file(self):
        with mock.patch.object(studio, "CliRunner", Engine(30)):
            res = TestClient(app).post("/api/studio/export", headers={"Origin": "https://voidhats.com"},
                                       data={"output_format": "DST", "name": "My Crest!"},
                                       files={"design": ("d.vp3", stitches()), "project": ("p.json", PROJECT)})
        self.assertEqual(res.status_code, 200, res.text[:200])
        self.assertIn('filename="My-Crest.dst"', res.headers["content-disposition"])
        self.assertEqual(res.headers["x-sewn-by"], "engine")
        self.assertIn("Content-Disposition", res.headers["access-control-expose-headers"])

    def test_a_broken_design_is_a_clear_refusal(self):
        res = TestClient(app).post("/api/studio/export", data={"output_format": "dst"}, files={"design": ("d.vp3", b"x")})
        self.assertEqual(res.status_code, 422)
        self.assertIn("could not be read", res.json()["detail"])


if __name__ == "__main__":
    unittest.main()
