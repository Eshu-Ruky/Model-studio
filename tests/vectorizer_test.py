"""Unit tests for services/inkstitch-api/app/vectorizer.py."""
from __future__ import annotations

import base64
import io
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "inkstitch-api"))

try:
    from PIL import Image, ImageDraw
    from app.vectorizer import (
        strip_card_background,
        vectorize_data_url,
        vectorize_image_bytes,
        vtracer_available,
    )
    DEPS_OK = True
except Exception:
    DEPS_OK = False


@unittest.skipUnless(DEPS_OK, "Pillow or vectorizer module unavailable")
class VectorizerTest(unittest.TestCase):
    def _sample_logo_png(self, opaque_bg: bool = False) -> bytes:
        bg = (255, 255, 255, 255) if opaque_bg else (0, 0, 0, 0)
        img = Image.new("RGBA", (180, 180), bg)
        draw = ImageDraw.Draw(img)
        draw.ellipse((24, 24, 156, 156), fill=(255, 85, 0, 255))
        draw.rectangle((62, 62, 118, 118), fill=(17, 19, 21, 255))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    def test_strip_card_background_removes_opaque_white_border(self) -> None:
        raw = Image.open(io.BytesIO(self._sample_logo_png(opaque_bg=True)))
        stripped = strip_card_background(raw)
        self.assertEqual(stripped.getpixel((0, 0))[3], 0)
        self.assertEqual(stripped.getpixel((90, 90))[3], 255)

    @unittest.skipUnless(DEPS_OK and vtracer_available(), "vtracer not installed")
    def test_vectorize_image_bytes_and_data_url_emit_valid_svg(self) -> None:
        png = self._sample_logo_png(opaque_bg=True)
        res = vectorize_image_bytes(png)
        self.assertIn("<svg", res["svg"])
        self.assertIn("viewBox=", res["svg"])
        self.assertIn("<path", res["svg"])
        self.assertGreaterEqual(res["paths"], 2)
        self.assertGreater(res["width"], 50)
        self.assertGreater(res["height"], 50)

        data_url = "data:image/png;base64," + base64.b64encode(png).decode("ascii")
        res2 = vectorize_data_url(data_url)
        self.assertEqual(res2["paths"], res["paths"])


if __name__ == "__main__":
    unittest.main()
