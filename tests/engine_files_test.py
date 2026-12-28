"""Unit tests for services/inkstitch-api/app/engine.py: machine files without pictures (direct downloads)."""
from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "inkstitch-api"))
try:
    from app import engine
    from PIL import Image
    DEPS_OK = True
except Exception:
    DEPS_OK = False


@unittest.skipUnless(DEPS_OK, "needs the API's packages")
class DirectFiles(unittest.TestCase):
    def test_size_must_touch_the_box(self):
        spec = engine.RenderRequestSpec(width_mm=70, height_mm=70)
        self.assertTrue(engine._fills(70.2, 45.6, spec))
        self.assertTrue(engine._fills(51.2, 70.2, spec))
        self.assertFalse(engine._fills(33.4, 15.1, spec))
        self.assertFalse(engine._fills(90, 40, spec))

    def test_picture_width_leaves_out_its_empty_edges(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "a.png"
            im = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
            im.paste((255, 0, 0, 255), (50, 25, 150, 75))
            im.save(path)
            self.assertAlmostEqual(engine._fit_width(path, engine.RenderRequestSpec(width_mm=70, height_mm=70)), 140)

    def test_a_step_that_takes_too_long_leaves_the_design_as_it_was(self):
        with tempfile.TemporaryDirectory() as td:
            svg = Path(td) / "d.svg"
            svg.write_text("before")

            class Slow(engine.CliRunner):
                def run(self, label, args, allow_fail=False):
                    svg.write_text("half done")
                    raise subprocess.TimeoutExpired("x", self.timeout)

            cli = Slow(Path(td))
            self.assertFalse(engine._in_time(cli, "s", [], [svg], 1))
            self.assertEqual((svg.read_text(), cli.timeout), ("before", 120))


if __name__ == "__main__":
    unittest.main()
