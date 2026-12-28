"""Unit tests for services/inkstitch-api/app/redraw.py: the shared AI redraw, without the AI."""
from __future__ import annotations

import base64
import io
import os
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services" / "inkstitch-api"))
try:
    from app import engine, redraw
    from PIL import Image
    DEPS_OK = True
except Exception:
    DEPS_OK = False

URL = {"VECTORIZER_URL": "https://ai.example/"}


def picture(color, ground=(0, 0, 0, 0)):
    im = Image.new("RGBA", (100, 60), ground)
    im.paste(color, (20, 10, 80, 50))
    return im


def data_url(im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


@unittest.skipUnless(DEPS_OK, "needs the API's packages")
class Redraw(unittest.TestCase):
    def setUp(self):
        redraw._asked.clear()

    def refused(self, im, status, **env):
        with mock.patch.dict(os.environ, {"VECTORIZER_URL": "", **env}), self.assertRaises(redraw.RedrawError) as e:
            redraw.redraw(data_url(im))
        self.assertEqual(e.exception.status, status)

    def test_the_page_has_a_colour_the_logo_does_not(self):
        page = lambda im: redraw.on_page(im).getpixel((0, 0))
        self.assertEqual(page(picture((200, 0, 0, 255))), (255, 255, 255))
        self.assertEqual(page(picture((250, 250, 250, 255))), (127, 127, 127))
        self.assertEqual(redraw.on_page(picture((250, 250, 250, 255))).getpixel((50, 30)), (250, 250, 250))
        self.assertEqual(page(picture((1, 2, 3, 255), ground=(9, 8, 7, 255))), (9, 8, 7))   # already has a page

    def test_off_means_nothing_is_asked(self):
        with mock.patch.object(redraw, "_ask", side_effect=AssertionError):
            self.refused(picture("red"), 503)

    def test_the_day_has_a_limit(self):
        with mock.patch.object(redraw, "_ask", side_effect=redraw.RedrawError("x", 503)) as ask:
            for status in (503, 503, 429, 429):
                self.refused(picture("red"), status, REDRAWS_PER_DAY="2", **URL)
        self.assertEqual(ask.call_count, 2)

    def test_the_service_is_asked_with_this_apis_own_account(self):
        seen = []

        def urlopen(request, timeout):
            seen.append(request)
            return io.BytesIO(b"token" if "metadata" in request.full_url else b'{"svg": "<svg/>"}')
        with mock.patch.dict(os.environ, URL), mock.patch("urllib.request.urlopen", urlopen):
            self.assertEqual(redraw._ask(b"png"), "<svg/>")
        self.assertTrue(seen[0].full_url.endswith("audience=https%3A%2F%2Fai.example"))
        self.assertEqual((seen[1].full_url, seen[1].data), ("https://ai.example/vectorize", b"png"))
        self.assertEqual(seen[1].headers["Authorization"], "Bearer token")

    def test_a_sleeping_or_unfinished_service_is_told_apart(self):
        for error, status in ((TimeoutError(), 503), (urllib.error.HTTPError("u", 422, "m", {}, None), 422),
                              (urllib.error.HTTPError("u", 403, "m", {}, None), 503)):
            with mock.patch("urllib.request.urlopen", side_effect=error):
                self.refused(picture("red"), status, VECTORIZER_AUTH="none", **URL)

    def test_a_changed_picture_is_refused_and_a_good_one_comes_with_its_words(self):
        def run(cli, label, args, allow_fail=False):
            if answer["accepted"]:
                Path(args[args.index("--out") + 1]).write_text("<svg id='clean'/>")
            return answer
        with mock.patch.object(redraw, "_ask", return_value="<svg/>"), mock.patch.object(engine.CliRunner, "run", run):
            answer = {"accepted": False}
            self.refused(picture("red"), 422, **URL)
            answer = {"accepted": True, "match": 0.99, "lettering": [{"text": "OAK"}], "shaded": False}
            with mock.patch.dict(os.environ, URL):
                got = redraw.redraw(data_url(picture("red")))
        self.assertEqual((got["svg"], got["lettering"], len(got["warnings"])), ("<svg id='clean'/>", ["OAK"], 1))

    def test_letters_are_grouped_by_line(self):
        svg = "".join(f'<path id="{i}"/>' for i in
                      ("redraw-2", "redraw-lettering-1-1", "redraw-lettering-1-2", "redraw-lettering-12-1"))
        self.assertEqual(engine.lettering_lines(svg),
                         [["redraw-lettering-1-1", "redraw-lettering-1-2"], ["redraw-lettering-12-1"]])


if __name__ == "__main__":
    unittest.main()
