"""AROGYAflow fusion service (PRD §10.4).

GET  /health -> { ok, model, device }
POST /fuse   -> multipart mri, pet, method=model|average
             -> { fusedImageBase64, metrics: {entropy, ssim, mutualInformation, qabf}, method, model, ms }

The SwinFusion model is loaded once at startup and kept in memory. FUSION_MODEL=off skips
loading it (tests and the fast e2e use method=average); method=model then returns 503.
Errors use the server's shape: { error: { code, message } }.
"""

from __future__ import annotations

import base64
import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Callable, Protocol

import numpy as np
from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .fusers import AVERAGE_NAME, MODEL_NAME, SwinFusionFuser, average_fuse, pick_device
from .metrics import all_metrics
from .preprocess import ImageError, decode_image, encode_png, prepare_pair, recombine

log = logging.getLogger("fusion")
METHODS = ("model", "average")


class Fuser(Protocol):
    name: str
    device: str

    def fuse(self, mri: np.ndarray, pet_y: np.ndarray) -> np.ndarray: ...


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}})


def _default_factory() -> Fuser | None:
    if os.environ.get("FUSION_MODEL", "on").lower() == "off":
        return None
    return SwinFusionFuser()


def create_app(fuser_factory: Callable[[], Fuser | None] = _default_factory) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        t0 = time.perf_counter()
        app.state.fuser = fuser_factory()
        f = app.state.fuser
        if f is None:
            app.state.device = pick_device()
            log.warning("Fusion model not loaded (FUSION_MODEL=off): only method=average works")
        else:
            app.state.device = f.device
            log.warning(
                "Fusion service ready on http://localhost:%s (%s, %s; %.1f s incl. warm-up)",
                os.environ.get("FUSION_PORT", "8001"), f.name, f.device, time.perf_counter() - t0,
            )
        yield

    app = FastAPI(title="AROGYAflow fusion service", lifespan=lifespan)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        missing = [str(e["loc"][-1]) for e in exc.errors() if e.get("type") == "missing"]
        if missing:
            return _error(400, "MISSING_FILE", f"Missing {', '.join(missing)}. Send both mri and pet images.")
        return _error(400, "BAD_REQUEST", "The request is not a valid multipart form with mri and pet images.")

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        return _error(exc.status_code, "HTTP_" + str(exc.status_code), str(exc.detail))

    @app.get("/health")
    async def health(request: Request):
        f = request.app.state.fuser
        return {"ok": True, "model": f.name if f else None, "device": request.app.state.device}

    @app.post("/fuse")
    async def fuse(request: Request):
        form = await request.form()
        method = form.get("method") or "model"
        if not isinstance(method, str) or method not in METHODS:
            return _error(400, "BAD_METHOD", "method must be 'model' or 'average'.")
        files = {}
        for field in ("mri", "pet"):
            item = form.get(field)
            if item is None or isinstance(item, str):
                return _error(400, "MISSING_FILE", f"Missing {field}. Send both mri and pet images.")
            files[field] = await item.read()

        fuser: Fuser | None = request.app.state.fuser
        if method == "model" and fuser is None:
            return _error(503, "MODEL_NOT_LOADED", "The fusion model is not loaded on this service.")

        def work():
            mri = decode_image(files["mri"], "mri", grayscale=True)
            pet = decode_image(files["pet"], "pet", grayscale=False)
            t0 = time.perf_counter()
            pair = prepare_pair(mri, pet)
            fused_y = fuser.fuse(pair.mri, pair.pet_y) if method == "model" else average_fuse(pair.mri, pair.pet_y)
            fused = recombine(fused_y, pair.pet_ycrcb)
            png = encode_png(fused)
            ms = (time.perf_counter() - t0) * 1000
            return png, all_metrics(pair.mri, pair.pet_y, fused_y), ms

        try:
            png, metrics, ms = await run_in_threadpool(work)
        except ImageError as e:
            return _error(400, e.code, e.message)
        return {
            "fusedImageBase64": base64.b64encode(png).decode("ascii"),
            "metrics": metrics,
            "method": method,
            "model": (fuser.name if method == "model" and fuser else AVERAGE_NAME),
            "ms": round(ms),
        }

    return app


app = create_app()
__all__ = ["app", "create_app", "MODEL_NAME"]
