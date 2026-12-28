"""AI redraw of a picture, through the service both sites share.

Unlimited-SVG runs on a rented graphics card in Digitize Studio's Google project
(My-Digitize-Studio, vectorizer/). It answers a picture with a new SVG of it. The CLI cleans
that for sewing and refuses it when it is not the same picture any more (`artwork redraw`).
Off while VECTORIZER_URL is empty.

The card costs money while it is awake and this API is open to anyone, so each running copy
of the API asks for at most REDRAWS_PER_DAY pictures a day.
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .engine import CliRunner
from .fonts import fonts_root

# Cloud Run gives this API 180 s for a request. A sleeping card needs one to two minutes to wake.
WAIT_SECONDS = 160
METADATA = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience="
PAGES = ((255, 255, 255), (127, 127, 127), (0, 160, 160), (200, 0, 200))
PAGE_DISTANCE = 60          # the CLI reads a shape within 25 of the page colour as bare fabric
_lock = threading.Lock()
_asked: list[float] = []


class RedrawError(RuntimeError):
    """No usable redraw; `status` is the HTTP answer."""

    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def service_url() -> str:
    return os.environ.get("VECTORIZER_URL", "").strip().rstrip("/")


def _count_one() -> None:
    limit = int(os.environ.get("REDRAWS_PER_DAY", "20"))
    now = time.time()
    with _lock:
        _asked[:] = [t for t in _asked if now - t < 86400]
        if len(_asked) >= limit:
            raise RedrawError("The AI redraw has done its pictures for today. Please try again tomorrow.", 429)
        _asked.append(now)


def on_page(img: Image.Image) -> Image.Image:
    """The picture on a page of one colour that none of its parts has.

    A logo with a clear background can have white parts. On a white page they would be taken
    for the page and left out.
    """
    rgba = img.convert("RGBA")
    if rgba.getchannel("A").getextrema()[0] == 255:
        return rgba.convert("RGB")
    small = rgba.copy()
    small.thumbnail((200, 200))
    pixels = np.asarray(small).reshape(-1, 4).astype(int)
    solid = pixels[pixels[:, 3] > 200, :3]

    def used(page: tuple[int, int, int]) -> int:
        return int((((solid - page) ** 2).sum(axis=1) < PAGE_DISTANCE ** 2).sum())
    few = max(1, len(solid) // 200)      # edge pixels don't count
    page = next((p for p in PAGES if used(p) <= few), min(PAGES, key=used))
    out = Image.new("RGB", rgba.size, page)
    out.paste(rgba, mask=rgba.getchannel("A"))
    return out


def _token(audience: str) -> str:
    """Proof of who is calling: this Cloud Run service's own Google account."""
    ask = urllib.request.Request(METADATA + urllib.parse.quote(audience, safe=""), headers={"Metadata-Flavor": "Google"})
    with urllib.request.urlopen(ask, timeout=10) as reply:
        return reply.read().decode()


def _ask(png: bytes) -> str:
    base = service_url()
    try:
        headers = {"Content-Type": "image/png"}
        if os.environ.get("VECTORIZER_AUTH", "google") == "google":
            headers["Authorization"] = f"Bearer {_token(base)}"
        ask = urllib.request.Request(f"{base}/vectorize", data=png, headers=headers)
        with urllib.request.urlopen(ask, timeout=WAIT_SECONDS) as reply:
            return json.loads(reply.read())["svg"]
    except urllib.error.HTTPError as exc:
        if exc.code == 422:
            raise RedrawError("The AI could not finish a drawing of this picture.") from exc
        raise RedrawError("The AI redraw is not available right now.", 503) from exc
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise RedrawError("The AI redraw did not answer. It may still be waking up: try again in a minute.",
                          503) from exc


def redraw(data_url: str) -> dict[str, Any]:
    """{"svg", "lettering", "warnings", "match"} for a picture; send the svg to /api/render with `redrawn`."""
    if not service_url():
        raise RedrawError("The AI redraw is switched off.", 503)
    try:
        img = on_page(Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[-1]))))
    except Exception as exc:
        raise RedrawError("This picture could not be opened.") from exc
    _count_one()
    buf = io.BytesIO()
    img.save(buf, "PNG")
    answer = _ask(buf.getvalue())
    with tempfile.TemporaryDirectory(prefix="capstudio-redraw-") as td:
        work = Path(td)
        art, raw, out = work / "art.png", work / "raw.svg", work / "redraw.svg"
        art.write_bytes(buf.getvalue())
        raw.write_text(answer, encoding="utf-8")
        got = CliRunner(work).run("artwork redraw", ["artwork", "redraw", "--redraw", str(raw), "--art", str(art),
                                                    "--out", str(out), "--fonts-dir", str(fonts_root())])
        if not got.get("accepted"):
            raise RedrawError("The AI changed something in this picture, so its drawing was not used.")
        svg = out.read_text(encoding="utf-8")
    words = [row["text"] for row in got.get("lettering") or []]
    warnings = []
    if words:
        warnings.append(f"The lettering was set again in a similar font. Check it against your picture: {', '.join(words)}.")
    if got.get("shaded"):
        warnings.append("Shading was simplified: each shaded area is one thread colour.")
    return {"svg": svg, "lettering": words, "warnings": warnings, "match": got.get("match")}
