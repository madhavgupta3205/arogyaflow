"""AROGYAflow fusion service (PRD §10.4).

GET  /health -> { ok, model, device }
POST /fuse   -> multipart mri, pet, method=model|average
             -> { fusedImageBase64, metrics: {entropy, ssim, mutualInformation, qabf}, method, model, ms }

The fused luminance is background-masked (app/masking.py), and the masked pixels get neutral colour,
before colour is recombined and the metrics are computed, so the metrics describe the image the doctor sees.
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
from .masking import apply_mask, background_mask, neutralise_chroma
from .metrics import all_metrics
from .preprocess import MAX_BYTES, ImageError, decode_image, encode_png, prepare_pair, recombine

log = logging.getLogger("fusion")
METHODS = ("model", "average")
# Two images of at most MAX_BYTES each plus the multipart framing and the method field.
MAX_BODY = 2 * MAX_BYTES + 64 * 1024


class BodyTooLarge(Exception):
    pass


def _limited(receive, cap: int):
    """Wrap an ASGI receive so the body stops being read (and spooled) past `cap` bytes."""
    seen = 0

    async def wrapped():
        nonlocal seen
        message = await receive()
        if message["type"] == "http.request":
            seen += len(message.get("body", b""))
            if seen > cap:
                raise BodyTooLarge()
        return message

    return wrapped


def _too_large_part(field: str) -> JSONResponse:
    return _error(400, "FILE_TOO_LARGE", f"{field}: the file is larger than 10 MB.")


async def _read_form(form) -> tuple[str, dict[str, bytes]] | JSONResponse:
    """method + the two images; each part's size is checked before it is read."""
    method = form.get("method") or "model"
    if not isinstance(method, str) or method not in METHODS:
        return _error(400, "BAD_METHOD", "method must be 'model' or 'average'.")
    files: dict[str, bytes] = {}
    for field in ("mri", "pet"):
        item = form.get(field)
        if item is None or isinstance(item, str):
            return _error(400, "MISSING_FILE", f"Missing {field}. Send both mri and pet images.")
        if item.size is not None and item.size > MAX_BYTES:
            return _too_large_part(field)
        data = await item.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            return _too_large_part(field)
        files[field] = data
    return method, files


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
        # Size limits before anything is read in full: the declared length, then a hard
        # cap while the multipart body streams in, then each part's size before .read().
        declared = request.headers.get("content-length")
        if declared is not None and declared.isdigit() and int(declared) > MAX_BODY:
            return _error(413, "REQUEST_TOO_LARGE", "Send two images of at most 10 MB each.")
        try:
            form = await Request(request.scope, _limited(request.receive, MAX_BODY)).form()
        except BodyTooLarge:
            return _error(413, "REQUEST_TOO_LARGE", "Send two images of at most 10 MB each.")
        try:
            parsed = await _read_form(form)
        finally:
            await form.close()  # removes any spooled temp files
        if isinstance(parsed, JSONResponse):
            return parsed
        method, files = parsed

        fuser: Fuser | None = request.app.state.fuser
        if method == "model" and fuser is None:
            return _error(503, "MODEL_NOT_LOADED", "The fusion model is not loaded on this service.")

        def work():
            mri = decode_image(files["mri"], "mri", grayscale=True)
            pet = decode_image(files["pet"], "pet", grayscale=False)
            t0 = time.perf_counter()
            pair = prepare_pair(mri, pet)
            raw_y = fuser.fuse(pair.mri, pair.pet_y) if method == "model" else average_fuse(pair.mri, pair.pet_y)
            # Background outside the head -> pure black, for every method: Y = 0 and neutral
            # colour. Metrics use the masked luminance (the image the doctor sees).
            mask = background_mask(pair.mri, pair.pet_y)
            fused_y = apply_mask(raw_y, mask)
            fused = recombine(fused_y, neutralise_chroma(pair.pet_ycrcb, mask))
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
