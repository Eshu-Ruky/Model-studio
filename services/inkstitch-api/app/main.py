"""Cap Studio Hosted Ink/Stitch CLI FastAPI Service."""
from __future__ import annotations

import json
import os
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from starlette.responses import Response, StreamingResponse

from .engine import EngineError, RenderRequestSpec, doctor_status, render_patch
from .fonts import FONTS
from .redraw import RedrawError, redraw, service_url
from .studio import MAX_PARTS, Part, StudioError, check_project, save, sew_steps, slug
from .vectorizer import VectorizerError, vectorize_data_url, vtracer_available

app = FastAPI(title="Cap Studio Ink/Stitch CLI API", version="1.1.0")

origins_env = os.environ.get("CORS_ORIGINS", "*").strip()
allow_origins = ["*"] if origins_env == "*" else [o.strip() for o in origins_env.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-Sewn-By"],
)


class RenderBody(BaseModel):
    svg: str | None = Field(default=None, max_length=2_000_000)
    png_data_url: str | None = Field(default=None, max_length=6_000_000)
    text: str | None = Field(default=None, max_length=64)
    font_id: str | None = Field(default="archivo-black", max_length=64)
    font_weight: int | None = Field(default=None, ge=100, le=900)
    text_color: str = Field(default="#ffffff", max_length=16)
    style: Literal["puff", "flat"] = "puff"
    width_mm: float = Field(default=70.0, ge=15.0, le=140.0)
    height_mm: float = Field(default=52.0, ge=10.0, le=90.0)
    cap_style: Literal["structured", "trucker", "unstructured"] = "structured"
    formats: list[str] = Field(default_factory=lambda: ["dst", "pes", "jef"])
    preview: bool = True
    redrawn: bool = False


class VectorizeBody(BaseModel):
    png_data_url: str = Field(..., max_length=8_000_000)
    filter_speckle: int = Field(default=10, ge=0, le=64)
    color_precision: int = Field(default=6, ge=2, le=8)
    layer_difference: int = Field(default=24, ge=4, le=64)


@app.get("/health")
def health():
    doc = doctor_status()
    return {"status": "ok" if doc.get("ok") else "degraded", "fonts": len(FONTS), "vtracer": vtracer_available(),
            "redraw": bool(service_url()), **doc}


@app.get("/fonts")
def list_fonts():
    return {"fonts": FONTS}


@app.post("/api/vectorize")
def api_vectorize(body: VectorizeBody):
    try:
        res = vectorize_data_url(
            body.png_data_url,
            filter_speckle=body.filter_speckle,
            color_precision=body.color_precision,
            layer_difference=body.layer_difference,
        )
        return {"ok": True, **res}
    except VectorizerError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"VTracer vectorization error: {exc}") from exc


class RedrawBody(BaseModel):
    png_data_url: str = Field(..., max_length=8_000_000)


@app.post("/api/redraw")
def api_redraw(body: RedrawBody):
    """The picture drawn again as clean shapes by the shared AI service (app/redraw.py)."""
    try:
        return {"ok": True, **redraw(body.png_data_url)}
    except RedrawError as exc:
        raise HTTPException(status_code=exc.status, detail=str(exc)) from exc
    except EngineError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/render")
def api_render(body: RenderBody):
    if not body.svg and not body.png_data_url and not (body.text and body.text.strip()):
        raise HTTPException(status_code=422, detail="Provide svg, png_data_url, or text to digitize.")
    try:
        return render_patch(
            RenderRequestSpec(
                svg=body.svg,
                png_b64=body.png_data_url,
                text=body.text,
                font_id=body.font_id,
                font_weight=body.font_weight,
                text_color=body.text_color,
                style=body.style,
                width_mm=body.width_mm,
                height_mm=body.height_mm,
                cap_style=body.cap_style,
                formats=body.formats,
                preview=body.preview,
                redrawn=body.redrawn,
            )
        )
    except EngineError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Ink/Stitch render error: {exc}") from exc


MAX_UPLOAD = 25_000_000


async def _bytes(f: UploadFile) -> bytes:
    data = await f.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="This design is too large to save.")
    return data


@app.post("/api/studio/export")
async def api_studio_export(
    design: UploadFile = File(...),
    output_format: str = Form(...),
    name: str = Form(default="design", max_length=200),
    project: UploadFile | None = File(default=None),
    hus: UploadFile | None = File(default=None),
    hooping: list[UploadFile] = File(default=[]),
    hooping_hus: list[UploadFile] = File(default=[]),
    hooping_project: list[UploadFile] = File(default=[]),
    team: list[UploadFile] = File(default=[]),
    team_name: list[str] = Form(default=[]),
    team_hus: list[UploadFile] = File(default=[]),
    team_project: list[UploadFile] = File(default=[]),
):
    """The machine file for a design saved in the embroidery editor (editor/src/site.ts in the CLI)."""
    if max(len(hooping), len(team)) > MAX_PARTS:
        raise HTTPException(status_code=422, detail=f"At most {MAX_PARTS} files can be saved at once.")
    try:
        async def parts_of(files, projects, huses, names) -> list[Part]:
            # Projects and HUS files come one for each stitch file, or not at all.
            got = [None] * len(files) if len(projects) != len(files) else [check_project(await _bytes(p)) for p in projects]
            own = [None] * len(files) if len(huses) != len(files) else [await _bytes(h) for h in huses]
            return [Part(n, await _bytes(f), p, h) for f, p, h, n in zip(files, got, own, names)]

        if hooping:
            parts = await parts_of(hooping, hooping_project, hooping_hus, [f"hooping-{i + 1}" for i in range(len(hooping))])
        elif team:
            if len(team_name) != len(team):
                raise StudioError("The names and files do not match.")
            parts = await parts_of(team, team_project, team_hus, team_name)
        else:
            parts = await parts_of([design], [project] if project else [], [hus] if hus else [], [name])
        data, file_name, by = await run_in_threadpool(save, parts, output_format.lower(), slug(name, "design"))
    except StudioError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return Response(data, media_type="application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="{file_name}"', "X-Sewn-By": by})


@app.post("/api/studio/sew")
async def api_studio_sew(project: UploadFile = File(...)):
    """A design from the embroidery editor sewn by Ink/Stitch, to show on the cap: one JSON object
    per line as it goes on (app/studio.py sew_steps), so the page can show how far it is."""
    try:
        design = check_project(await _bytes(project))
    except StudioError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return StreamingResponse((json.dumps(step) + "\n" for step in sew_steps(design)), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
