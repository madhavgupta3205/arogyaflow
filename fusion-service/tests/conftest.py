import os
from pathlib import Path

import cv2
import numpy as np
import pytest

os.environ.setdefault("FUSION_MODEL", "off")  # never load the weights in unit tests

DATASET = Path(__file__).resolve().parents[2] / "datasets" / "fusion"


def png_bytes(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


@pytest.fixture
def synthetic_pair() -> tuple[bytes, bytes]:
    """A 300x200 grayscale 'MRI' (ring) and a 300x200 colour 'PET' (blob), different sizes on purpose."""
    yy, xx = np.mgrid[0:200, 0:300]
    r = np.hypot(xx - 150, yy - 100)
    mri = np.where((r > 40) & (r < 70), 220, 30).astype(np.uint8)
    pet = np.zeros((200, 300, 3), np.uint8)
    pet[..., 2] = np.clip(255 - r * 3, 0, 255).astype(np.uint8)  # red blob
    pet[..., 1] = np.clip(128 - r, 0, 255).astype(np.uint8)
    return png_bytes(mri), png_bytes(pet)


@pytest.fixture
def dataset_pair() -> tuple[bytes, bytes] | None:
    mri, pet = DATASET / "MRI" / "25015.png", DATASET / "PET" / "25015.png"
    if not (mri.exists() and pet.exists()):
        return None
    return mri.read_bytes(), pet.read_bytes()


def png_declaring(width: int, height: int) -> bytes:
    """A tiny, well-formed PNG whose header declares width x height (8-bit grayscale)."""
    import struct
    import zlib

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)
    idat = zlib.compress(b"\x00" * (width + 1) * 4)  # a few rows only; a decoder would fail later
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def jpeg_declaring(width: int, height: int) -> bytes:
    """SOI + APP0 + SOF0 declaring width x height (no scan data)."""
    import struct

    app0 = b"\xff\xe0" + struct.pack(">H", 16) + b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof0 = b"\xff\xc0" + struct.pack(">HBHHB", 11, 8, height, width, 1) + b"\x01\x11\x00"
    return b"\xff\xd8" + app0 + sof0 + b"\xff\xd9"


@pytest.fixture
def no_decode(monkeypatch):
    """Fails the test if any image is decoded."""
    import app.preprocess as pre

    def boom(*_a, **_k):
        raise AssertionError("cv2.imdecode was called")

    monkeypatch.setattr(pre.cv2, "imdecode", boom)
