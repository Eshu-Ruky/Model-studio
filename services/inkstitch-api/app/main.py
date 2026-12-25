"""Cap Studio Hosted Ink/Stitch CLI FastAPI Service."""
from __future__ import annotations

import os
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .engine import EngineError, RenderRequestSpec, doctor_status, render_patch
from .fonts import FONTS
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


class VectorizeBody(BaseModel):
    png_data_url: str = Field(..., max_length=8_000_000)
    filter_speckle: int = Field(default=10, ge=0, le=64)
    color_precision: int = Field(default=6, ge=2, le=8)
    layer_difference: int = Field(default=24, ge=4, le=64)


@app.get("/health")
def health():
    doc = doctor_status()
    return {"status": "ok" if doc.get("ok") else "degraded", "fonts": len(FONTS), "vtracer": vtracer_available(), **doc}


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
            )
        )
    except EngineError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Ink/Stitch render error: {exc}") from exc
