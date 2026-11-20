"""Image decoding and PRD §10.3 preprocessing.

MRI -> grayscale 256x256. PET (pseudo-colour) -> 256x256 BGR -> YCrCb; the fusion runs on
MRI + PET's Y channel, and the fused Y is recombined with PET's Cr/Cb into a colour image.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

SIZE = 256
MAX_BYTES = 10 * 1024 * 1024  # same limit as result uploads (§9.5)

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_MAGIC = b"\xff\xd8\xff"


class ImageError(Exception):
    """A client error about one input image (mapped to HTTP 400)."""

    code = "BAD_IMAGE"

    def __init__(self, field: str, message: str):
        super().__init__(f"{field}: {message}")
        self.field = field
        self.message = f"{field}: {message}"


class UnsupportedImage(ImageError):
    code = "UNSUPPORTED_TYPE"


class UnreadableImage(ImageError):
    code = "UNREADABLE_IMAGE"


class ImageTooLarge(ImageError):
    code = "FILE_TOO_LARGE"


def sniff(data: bytes) -> str | None:
    if data.startswith(PNG_MAGIC):
        return "png"
    if data.startswith(JPEG_MAGIC):
        return "jpg"
    return None


def decode_image(data: bytes, field: str, *, grayscale: bool) -> np.ndarray:
    """Decode PNG/JPEG bytes. Raises an ImageError with a message a person can act on."""
    if len(data) == 0:
        raise UnreadableImage(field, "the file is empty. Upload a PNG or JPG image.")
    if len(data) > MAX_BYTES:
        raise ImageTooLarge(field, "the file is larger than 10 MB.")
    if sniff(data) is None:
        raise UnsupportedImage(field, "only PNG or JPG images can be fused.")
    flag = cv2.IMREAD_GRAYSCALE if grayscale else cv2.IMREAD_COLOR
    img = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), flag)
    if img is None or img.size == 0:
        raise UnreadableImage(field, "the image could not be read. It may be damaged.")
    return img


@dataclass
class PreparedPair:
    mri: np.ndarray  # (256, 256) uint8
    pet_bgr: np.ndarray  # (256, 256, 3) uint8
    pet_ycrcb: np.ndarray  # (256, 256, 3) uint8, channels Y, Cr, Cb

    @property
    def pet_y(self) -> np.ndarray:
        return self.pet_ycrcb[..., 0]


def prepare_pair(mri_gray: np.ndarray, pet_bgr: np.ndarray) -> PreparedPair:
    mri = cv2.resize(mri_gray, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    pet = cv2.resize(pet_bgr, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    return PreparedPair(mri=mri, pet_bgr=pet, pet_ycrcb=cv2.cvtColor(pet, cv2.COLOR_BGR2YCrCb))


def recombine(fused_y: np.ndarray, pet_ycrcb: np.ndarray) -> np.ndarray:
    """Fused Y + PET's Cr/Cb -> BGR colour image."""
    out = pet_ycrcb.copy()
    out[..., 0] = fused_y
    return cv2.cvtColor(out, cv2.COLOR_YCrCb2BGR)


def encode_png(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise RuntimeError("PNG encoding failed")
    return buf.tobytes()
