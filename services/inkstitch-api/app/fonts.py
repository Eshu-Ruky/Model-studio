"""Curated OFL embroidery font catalog + variable-weight TTF instancing for cli-anything-inkstitch."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

FONTS: list[dict[str, Any]] = [
    {"id": "archivo-black", "family": "Archivo Black", "file": "ArchivoBlack-Regular.ttf", "style": "Bold block", "stem_ratio": 0.319, "puff_compatible": True, "merge_joins": False, "variable": False, "weights": [400], "default_weight": 400},
    {"id": "alfa-slab-one", "family": "Alfa Slab One", "file": "AlfaSlabOne-Regular.ttf", "style": "Bold slab serif", "stem_ratio": 0.359, "puff_compatible": True, "merge_joins": False, "variable": False, "weights": [400], "default_weight": 400},
    {"id": "bungee", "family": "Bungee", "file": "Bungee-Regular.ttf", "style": "Bold block", "stem_ratio": 0.312, "puff_compatible": True, "merge_joins": False, "variable": False, "weights": [400], "default_weight": 400},
    {"id": "anton", "family": "Anton", "file": "Anton-Regular.ttf", "style": "Condensed block", "stem_ratio": 0.201, "puff_compatible": True, "merge_joins": False, "variable": False, "weights": [400], "default_weight": 400},
    {"id": "oswald", "family": "Oswald", "file": "Oswald-Variable.ttf", "style": "Condensed sans", "stem_ratio": 0.138, "puff_compatible": True, "merge_joins": False, "variable": True, "weights": [300, 400, 500, 600, 700], "default_weight": 700},
    {"id": "playfair-display", "family": "Playfair Display", "file": "PlayfairDisplay-Variable.ttf", "style": "Classic serif", "stem_ratio": 0.225, "puff_compatible": False, "merge_joins": False, "variable": True, "weights": [400, 500, 600, 700, 800, 900], "default_weight": 700},
    {"id": "dancing-script", "family": "Dancing Script", "file": "DancingScript-Variable.ttf", "style": "Brush script", "stem_ratio": 0.087, "puff_compatible": False, "merge_joins": True, "variable": True, "weights": [400, 500, 600, 700], "default_weight": 700},
    {"id": "graduate", "family": "Graduate", "file": "Graduate-Regular.ttf", "style": "Collegiate", "stem_ratio": 0.123, "puff_compatible": False, "merge_joins": False, "variable": False, "weights": [400], "default_weight": 400},
    {"id": "lobster", "family": "Lobster", "file": "Lobster-Regular.ttf", "style": "Retro script", "stem_ratio": 0.123, "puff_compatible": False, "merge_joins": True, "variable": False, "weights": [400], "default_weight": 400},
    {"id": "pacifico", "family": "Pacifico", "file": "Pacifico-Regular.ttf", "style": "Script", "stem_ratio": 0.107, "puff_compatible": False, "merge_joins": True, "variable": False, "weights": [400], "default_weight": 400},
]

FONTS_BY_ID = {f["id"]: f for f in FONTS}


def fonts_root() -> Path:
    return Path(os.environ.get("FONTS_DIR", "/srv/fonts"))


def find_font_spec(font_id: str | None) -> dict[str, Any]:
    if font_id and font_id in FONTS_BY_ID:
        return FONTS_BY_ID[font_id]
    return FONTS_BY_ID["archivo-black"]


def resolve_font_path(font_id: str | None, weight: int | None, work_dir: Path) -> tuple[Path | None, dict[str, Any]]:
    """Locate the TTF file for `font_id`; for variable fonts with a custom weight,
    instantiate a static TTF at `wght=weight` using fontTools so cli-anything-inkstitch
    renders exact stem thickness."""
    spec = find_font_spec(font_id)
    root = fonts_root()
    candidates = [root / "files" / spec["file"], root / spec["file"]]
    src = next((p for p in candidates if p.is_file()), None)
    if src is None:
        return None, spec

    if spec.get("variable") and weight is not None:
        clamped = max(min(spec["weights"]), min(max(spec["weights"]), int(weight)))
        try:
            from fontTools.ttLib import TTFont
            from fontTools.varLib import instancer

            tt = TTFont(str(src))
            if "fvar" in tt:
                inst = instancer.instantiateVariableFont(tt, {"wght": float(clamped)}, inplace=False)
                out = work_dir / f"{spec['id']}-w{clamped}.ttf"
                inst.save(str(out))
                return out, spec
        except Exception:
            pass
    return src, spec
