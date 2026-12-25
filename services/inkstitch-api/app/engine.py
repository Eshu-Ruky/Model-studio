"""Adapter around Eshu-Ruky/cli-anything-inkstitch for Cap Studio Embroidery Studio."""
from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .fonts import resolve_font_path
from .puff_relief import add_puff_relief_rgba, recover_rgba_from_wb
from .vectorizer import VectorizerError, vectorize_data_url, vtracer_available

SUPPORTED_FORMATS = ("dst", "pes", "jef", "exp")
BLANK_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="377.95" height="377.95" '
    'viewBox="0 0 377.95 377.95"></svg>'
)


class EngineError(RuntimeError):
    pass


@dataclass
class RenderRequestSpec:
    svg: str | None = None
    png_b64: str | None = None
    text: str | None = None
    font_id: str | None = "archivo-black"
    font_weight: int | None = None
    text_color: str = "#ffffff"
    style: str = "puff"  # "puff" | "flat"
    width_mm: float = 70.0
    height_mm: float = 52.0
    cap_style: str = "structured"  # "structured" | "trucker" | "unstructured"
    formats: list[str] = field(default_factory=lambda: ["dst", "pes", "jef"])


class CliRunner:
    def __init__(self, work: Path, timeout: int = 120):
        self.work = work
        self.timeout = timeout
        self.cli_bin = os.environ.get("INKSTITCH_CLI", "cli-anything-inkstitch")
        self.steps: list[dict[str, Any]] = []

    def run(self, label: str, args: list[str], allow_fail: bool = False) -> dict[str, Any]:
        cmd = [self.cli_bin, "--json", *args]
        proc = subprocess.run(
            cmd,
            cwd=self.work,
            capture_output=True,
            text=True,
            timeout=self.timeout,
            check=False,
        )
        payload: dict[str, Any] = {}
        raw = (proc.stdout or "").strip()
        if raw:
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                payload = {"raw": raw[-1000:]}
        self.steps.append({"step": label, "exit": proc.returncode})
        if proc.returncode != 0 and not allow_fail:
            detail = payload.get("error") or payload.get("message") or proc.stderr[-800:] or raw[-800:]
            raise EngineError(f"{label} failed (exit {proc.returncode}): {detail}")
        return payload


def doctor_status() -> dict[str, Any]:
    cli_bin = os.environ.get("INKSTITCH_CLI", "cli-anything-inkstitch")
    if not shutil.which(cli_bin):
        return {"ok": False, "error": f"{cli_bin} not found on PATH"}
    proc = subprocess.run([cli_bin, "--json", "doctor"], capture_output=True, text=True, timeout=30, check=False)
    try:
        data = json.loads(proc.stdout)
    except Exception:
        data = {"raw": (proc.stdout or proc.stderr)[-500:]}
    return {"ok": proc.returncode == 0, "doctor": data}


def render_patch(spec: RenderRequestSpec) -> dict[str, Any]:
    """Run cli-anything-inkstitch end-to-end and return transparent realistic PNG, stats, and machine files."""
    with tempfile.TemporaryDirectory(prefix="capstudio-ink-") as td:
        work = Path(td)
        out_dir = work / "out"
        out_dir.mkdir(parents=True, exist_ok=True)
        proj = str(work / "patch.inkstitch-cli.json")
        svg_path = work / "design.svg"
        cli = CliRunner(work)
        warnings: list[str] = []

        # 1. Load source artwork or blank canvas for lettering-only patches
        svg_source = spec.svg if (spec.svg and spec.svg.strip()) else None
        if not svg_source and spec.png_b64 and vtracer_available():
            try:
                vec = vectorize_data_url(spec.png_b64)
                if vec.get("svg"):
                    svg_source = vec["svg"]
            except VectorizerError as exc:
                warnings.append(f"VTracer pre-vectorization fallback used: {exc}")

        if svg_source:
            svg_path.write_text(svg_source, encoding="utf-8")
            cli.run("document open", ["document", "open", "--project", proj, "--svg", str(svg_path)])
            cli.run("document prep", ["document", "prep", "--project", proj, "--illustrator-rings", "satin"], allow_fail=True)
            cli.run("document resize", ["document", "resize", "--project", proj, "--fit", f"{spec.width_mm:g}x{spec.height_mm:g}"], allow_fail=True)
        elif spec.png_b64:
            raw_b64 = spec.png_b64.split(",", 1)[-1]
            img_path = work / "input.png"
            img_path.write_bytes(base64.b64decode(raw_b64))
            svg_path.write_text(BLANK_SVG, encoding="utf-8")
            cli.run("document open", ["document", "open", "--project", proj, "--svg", str(svg_path)])
            cli.run(
                "document import-image",
                ["document", "import-image", "--project", proj, "--image", str(img_path), "--width-mm", f"{spec.width_mm:g}"],
            )
            cli.run("document prep", ["document", "prep", "--project", proj], allow_fail=True)
        else:
            svg_path.write_text(BLANK_SVG, encoding="utf-8")
            cli.run("document open", ["document", "open", "--project", proj, "--svg", str(svg_path)])

        # 2. Cap digitization context (structured 59FIFTY / trucker Snapback)
        cli.run(
            "document set-context",
            [
                "document", "set-context", "--project", proj,
                "--material", "structured wool cap crown",
                "--stretch", "low",
                "--thread", "40wt polyester",
                "--stabilizer", "cap tear-away",
                "--cap-style", spec.cap_style if spec.cap_style in ("structured", "trucker", "unstructured") else "structured",
            ],
            allow_fail=True,
        )

        # 3. Optional custom name / monogram lettering via tools text-to-satin (with variable font thickness!)
        text_puff_ids: list[str] = []
        if spec.text and spec.text.strip():
            font_path, font_spec = resolve_font_path(spec.font_id, spec.font_weight, work)
            if font_path is None:
                warnings.append(f"Font '{spec.font_id}' TTF not installed in container; skipped native text-to-satin.")
            else:
                before = {e.get("id") for e in (cli.run("element list", ["element", "list", "--project", proj], allow_fail=True).get("elements") or [])}
                cap_h = max(8.0, min(spec.height_mm * 0.72, 32.0))
                t_args = [
                    "tools", "text-to-satin", "--project", proj,
                    "--font", str(font_path),
                    "--text", spec.text.strip(),
                    "--height-mm", f"{cap_h:g}",
                    "--color", spec.text_color or "#ffffff",
                    "--cx-mm", f"{spec.width_mm / 2:g}",
                    "--cy-mm", f"{spec.height_mm / 2:g}",
                ]
                if font_spec.get("merge_joins"):
                    t_args.append("--merge-joins")
                cli.run("tools text-to-satin", t_args)
                after = cli.run("element list", ["element", "list", "--project", proj], allow_fail=True).get("elements") or []
                text_puff_ids = [e["id"] for e in after if e.get("id") not in before and e.get("stitch_type") == "satin_column"]

        # 4. Auto-convert eligible shapes to satin columns, cap sequence (bottom-up center-out), optimize trims
        if spec.svg or spec.png_b64:
            cli.run("tools shapes-to-satin", ["tools", "shapes-to-satin", "--project", proj], allow_fail=True)
        cli.run("tools sequence", ["tools", "sequence", "--project", proj, "--cap"], allow_fail=True)
        cli.run("tools optimize-trims", ["tools", "optimize-trims", "--project", proj], allow_fail=True)

        # 5. Apply real 3D Puff rules (sequence BEFORE puff, never after — per skills/3d-puff/SKILL.md)
        puff_applied = 0
        if spec.style == "puff":
            elems = cli.run("element list", ["element", "list", "--project", proj], allow_fail=True).get("elements") or []
            satin_ids = [e["id"] for e in elems if e.get("id") and e.get("stitch_type") == "satin_column"]
            target_ids = satin_ids or text_puff_ids
            if target_ids:
                plan = cli.run(
                    "tools puff (dry-run)",
                    ["tools", "puff", "--project", proj, "--ids", ",".join(target_ids), "--dry-run"],
                    allow_fail=True,
                )
                ok_cols = [c.get("id") for c in (plan.get("columns") or []) if c.get("id")]
                if ok_cols:
                    cli.run("tools puff", ["tools", "puff", "--project", proj, "--ids", ",".join(ok_cols)], allow_fail=True)
                    puff_applied = len(ok_cols)
                elif text_puff_ids:
                    # Fallback to padded raised lettering if columns are thinner than 3mm foam threshold
                    cli.run("tools raise-lettering", ["tools", "raise-lettering", "--project", proj, "--style", "padded"], allow_fail=True)
                    warnings.append("Letter strokes are narrower than 3mm foam minimum — applied multi-layer raised satin padding.")
                else:
                    warnings.append("Some shapes are outside the 3–7mm 3D foam column range and will sew flat.")

        # 6. Realistic transparent-background render (white + black matte recovery + 3D puff relief)
        png_w = out_dir / "realistic-white.png"
        png_b = out_dir / "realistic-black.png"
        preview_bytes: bytes | None = None
        try:
            cli.run("preview realistic (white)", [
                "preview", "realistic", "--project", proj, "--out", str(png_w), "--dpi", "200", "--fabric-color", "#ffffff",
            ])
            cli.run("preview realistic (black)", [
                "preview", "realistic", "--project", proj, "--out", str(png_b), "--dpi", "200", "--fabric-color", "#000000",
            ])
            if png_w.is_file() and png_b.is_file():
                preview_bytes = recover_rgba_from_wb(png_w.read_bytes(), png_b.read_bytes())
                if spec.style == "puff":
                    preview_bytes = add_puff_relief_rgba(preview_bytes, px_per_mm=200 / 25.4)
        except EngineError as exc:
            warnings.append(f"Realistic Inkscape preview fallback used: {exc}")

        # 7. Export machine files (.dst, .pes, .jef, .exp) + stitch-plan stats
        files: dict[str, str] = {}
        primary_dst: Path | None = None
        req_fmts = [f.lower() for f in (spec.formats or ["dst", "pes"]) if f.lower() in SUPPORTED_FORMATS]
        if "dst" not in req_fmts:
            req_fmts.insert(0, "dst")
        for fmt in req_fmts:
            out_file = out_dir / f"patch.{fmt}"
            res = cli.run(f"export {fmt}", ["export", "file", "--project", proj, "--format", fmt, "--out", str(out_file)], allow_fail=True)
            if out_file.is_file():
                files[fmt] = base64.b64encode(out_file.read_bytes()).decode("ascii")
                if fmt == "dst":
                    primary_dst = out_file
            elif res.get("error"):
                warnings.append(f"{fmt.upper()} export warning: {res['error']}")

        if svg_path.is_file():
            files["svg"] = base64.b64encode(svg_path.read_bytes()).decode("ascii")

        # Fallback to stitch-sim PNG if realistic render failed
        stitch_sim_b64: str | None = None
        if primary_dst is not None:
            sim_png = out_dir / "stitch-sim.png"
            cli.run("preview stitch-sim", ["preview", "stitch-sim", "--dst", str(primary_dst), "--out", str(sim_png)], allow_fail=True)
            if sim_png.is_file():
                sim_bytes = sim_png.read_bytes()
                stitch_sim_b64 = "data:image/png;base64," + base64.b64encode(sim_bytes).decode("ascii")
                if preview_bytes is None:
                    preview_bytes = sim_bytes

        stats = cli.run("preview stats", ["preview", "stats", "--project", proj], allow_fail=True)
        if preview_bytes is None:
            raise EngineError("Ink/Stitch engine did not produce a preview image.")

        return {
            "ok": True,
            "preview_png": "data:image/png;base64," + base64.b64encode(preview_bytes).decode("ascii"),
            "stitch_sim_png": stitch_sim_b64,
            "stats": {
                "stitches": stats.get("stitches") or stats.get("total_stitches") or 0,
                "color_changes": stats.get("color_changes") or len(stats.get("color_stops") or []),
                "width_mm": round(float(stats.get("width_mm") or spec.width_mm), 1),
                "height_mm": round(float(stats.get("height_mm") or spec.height_mm), 1),
                "color_stops": stats.get("color_stops") or [],
                "puff_columns": puff_applied,
                "style": spec.style,
            },
            "warnings": warnings,
            "files": files,
        }
