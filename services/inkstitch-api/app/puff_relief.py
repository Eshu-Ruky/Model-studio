"""Transparent-background alpha matting + 3D puff relief lighting for Ink/Stitch realistic renders.

Adapted from Eshu-Ruky/My-Digitize-Studio (api/app/services/puff_relief.py) with dual-background
(white + black) alpha recovery so realistic Ink/Stitch renders wrap cleanly onto any 3D cap fabric.
"""
from __future__ import annotations

import io
import numpy as np
from PIL import Image, ImageFilter

HIGHLIGHT_CEILING = 0.94


def recover_rgba_from_wb(on_white_png: bytes, on_black_png: bytes) -> bytes:
    """Recover true per-pixel thread RGBA from renders on pure white (#ffffff) and pure black (#000000).

    For a foreground pixel (C, a):
      on_white = a * C + (1 - a) * 1
      on_black = a * C
      => a = 1 - mean(on_white - on_black)
      => C = on_black / a
    """
    w_im = Image.open(io.BytesIO(on_white_png)).convert("RGB")
    b_im = Image.open(io.BytesIO(on_black_png)).convert("RGB")
    if w_im.size != b_im.size:
        b_im = b_im.resize(w_im.size, Image.Resampling.BILINEAR)

    w = np.asarray(w_im, dtype=np.float32) / 255.0
    b = np.asarray(b_im, dtype=np.float32) / 255.0
    diff = np.clip(w - b, 0.0, 1.0)
    alpha = np.clip(1.0 - diff.mean(axis=-1), 0.0, 1.0)
    # Suppress tiny anti-aliasing background noise
    alpha = np.where(alpha < 0.02, 0.0, alpha)

    safe_a = np.maximum(alpha[..., None], 1e-4)
    color = np.clip(b / safe_a, 0.0, 1.0)
    color = np.where(alpha[..., None] > 0.0, color, 0.0)

    rgba = np.concatenate([color, alpha[..., None]], axis=-1)
    out = io.BytesIO()
    Image.fromarray((rgba * 255.0).round().astype(np.uint8), mode="RGBA").save(out, format="PNG")
    return out.getvalue()


def add_puff_relief_rgba(rgba_png: bytes, px_per_mm: float = 200 / 25.4) -> bytes:
    """Apply directional 3D puff foam top-left bevel lighting and soft cast shadow to a transparent RGBA render."""
    im = Image.open(io.BytesIO(rgba_png)).convert("RGBA")
    shift = max(2, int(round(0.75 * px_per_mm)))
    blur = shift * 0.65
    pad = shift + int(np.ceil(2.5 * blur))

    padded = Image.new("RGBA", (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
    padded.paste(im, (pad, pad))

    arr = np.asarray(padded, dtype=np.float32) / 255.0
    rgb = arr[..., :3]
    alpha = arr[..., 3]

    mask_im = Image.fromarray((alpha * 255).astype(np.uint8), mode="L")
    soft = np.asarray(mask_im.filter(ImageFilter.GaussianBlur(max(1.5, 0.45 * px_per_mm))), dtype=np.float32) / 255.0
    gy, gx = np.gradient(soft)
    light = np.clip((gx + gy) * (4.2 * px_per_mm / 8.0), -1.0, 1.0) * alpha
    lit, shade = np.clip(light, 0.0, None), np.clip(light, None, 0.0)

    lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    gain = 1.0 + (0.42 * lit + 0.07 * alpha) * (1.0 - lum)
    brightest = rgb.max(axis=-1)
    limit = np.maximum(HIGHLIGHT_CEILING, brightest) / np.maximum(brightest, 1e-3)
    rgb = rgb * np.minimum(gain, limit)[..., None]
    rgb = rgb * (1.0 + 0.52 * shade)[..., None]

    # Soft cast shadow underneath/down-right of raised puff where foreground is transparent
    shadow_im = mask_im.transform(mask_im.size, Image.AFFINE, (1, 0, -shift, 0, 1, -shift), fillcolor=0)
    shadow = np.asarray(shadow_im.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255.0
    shadow_alpha = np.clip(shadow * 0.42 * (1.0 - alpha), 0.0, 1.0)

    out_alpha = np.clip(alpha + shadow_alpha, 0.0, 1.0)
    safe_out = np.maximum(out_alpha[..., None], 1e-4)
    out_rgb = np.clip((rgb * alpha[..., None]) / safe_out, 0.0, 1.0)

    out_rgba = np.concatenate([out_rgb, out_alpha[..., None]], axis=-1)
    out = io.BytesIO()
    Image.fromarray((out_rgba * 255.0).round().astype(np.uint8), mode="RGBA").save(out, format="PNG")
    return out.getvalue()
