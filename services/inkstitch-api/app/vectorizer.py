"""Fast Rust VTracer raster-to-Bezier SVG vectorizer for Cap Studio Ink/Stitch API."""
from __future__ import annotations

import base64
import io
import re
from collections import deque
from typing import Any

from PIL import Image

try:
    import vtracer  # type: ignore
except Exception:  # pragma: no cover - optional runtime fallback
    vtracer = None


class VectorizerError(RuntimeError):
    pass


def vtracer_available() -> bool:
    return vtracer is not None


def strip_card_background(img: Image.Image, tolerance: int = 28) -> Image.Image:
    """Remove opaque uniform card background via border flood-fill when image has no transparency."""
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    a_min, _ = alpha.getextrema()
    if a_min < 250:
        return rgba

    w, h = rgba.size
    if w < 4 or h < 4:
        return rgba
    px = rgba.load()
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    br = sum(c[0] for c in corners) // 4
    bg = sum(c[1] for c in corners) // 4
    bb = sum(c[2] for c in corners) // 4

    def near_bg(rgb: tuple[int, int, int, int]) -> bool:
        return abs(rgb[0] - br) <= tolerance and abs(rgb[1] - bg) <= tolerance and abs(rgb[2] - bb) <= tolerance

    # Only strip if at least 3 corners agree on the background color
    if sum(1 for c in corners if near_bg(c)) < 3:
        return rgba

    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if near_bg(px[x, y]):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if near_bg(px[x, y]):
                idx = y * w + x
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((x, y))

    while q:
        x, y = q.popleft()
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx] and near_bg(px[nx, ny]):
                    visited[idx] = 1
                    q.append((nx, ny))
    return rgba


def _ensure_viewbox(svg_text: str, w: int, h: int) -> str:
    if "viewBox=" in svg_text:
        return svg_text
    return re.sub(r"<svg\b", f'<svg viewBox="0 0 {w} {h}"', svg_text, count=1)


def vectorize_image_bytes(
    img_bytes: bytes,
    *,
    filter_speckle: int = 10,
    color_precision: int = 6,
    layer_difference: int = 24,
    max_dim: int = 1024,
) -> dict[str, Any]:
    """Convert raw PNG/JPG/WebP/GIF bytes into a clean embroidery-ready Bezier SVG."""
    if vtracer is None:
        raise VectorizerError("vtracer package is not installed on this server.")

    try:
        src = Image.open(io.BytesIO(img_bytes))
        rgba = strip_card_background(src)
    except Exception as exc:
        raise VectorizerError(f"Could not decode input image: {exc}") from exc

    bbox = rgba.getchannel("A").getbbox()
    if bbox is None:
        raise VectorizerError("Input image is completely transparent.")
    x0, y0, x1, y1 = bbox
    pad = 4
    w_all, h_all = rgba.size
    rgba = rgba.crop((max(0, x0 - pad), max(0, y0 - pad), min(w_all, x1 + pad), min(h_all, y1 + pad)))

    w, h = rgba.size
    if max(w, h) > max_dim:
        sc = max_dim / max(w, h)
        w = max(16, int(round(w * sc)))
        h = max(16, int(round(h * sc)))
        rgba = rgba.resize((w, h), Image.Resampling.LANCZOS)

    buf = io.BytesIO()
    rgba.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    if hasattr(vtracer, "Config") and hasattr(vtracer, "convert_bytes"):
        cfg = vtracer.Config(
            mode="spline",
            hierarchical="stacked",
            filter_speckle=int(filter_speckle),
            color_precision=int(color_precision),
            layer_difference=int(layer_difference),
            corner_threshold=55,
            length_threshold=4.0,
            max_iterations=10,
            splice_threshold=45,
            path_precision=2,
            simplify=True,
            optimize=True,
        )
        svg_text = vtracer.convert_bytes(png_bytes, cfg)
    elif hasattr(vtracer, "convert_raw_image_to_svg"):
        svg_text = vtracer.convert_raw_image_to_svg(
            png_bytes,
            img_format="png",
            colormode="color",
            hierarchical="stacked",
            mode="spline",
            filter_speckle=int(filter_speckle),
            color_precision=int(color_precision),
            layer_difference=int(layer_difference),
            corner_threshold=55,
            length_threshold=4.0,
            max_iterations=10,
            splice_threshold=45,
            path_precision=2,
        )
    else:
        raise VectorizerError("Unsupported vtracer API version.")

    if not svg_text or "<path" not in svg_text:
        raise VectorizerError("VTracer did not detect any vector paths in this image.")

    svg_text = _ensure_viewbox(svg_text, w, h)
    path_count = len(re.findall(r"<path\b", svg_text))
    return {"svg": svg_text, "width": w, "height": h, "paths": path_count}


def vectorize_data_url(data_url: str, **kwargs: Any) -> dict[str, Any]:
    raw_b64 = data_url.split(",", 1)[-1].strip()
    try:
        img_bytes = base64.b64decode(raw_b64)
    except Exception as exc:
        raise VectorizerError(f"Invalid base64 image payload: {exc}") from exc
    return vectorize_image_bytes(img_bytes, **kwargs)
