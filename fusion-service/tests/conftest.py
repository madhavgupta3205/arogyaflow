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
