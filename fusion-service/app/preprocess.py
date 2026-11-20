"""Image decoding and PRD §10.3 preprocessing.

Each image is padded to a square with black borders (centred, never stretched), then
MRI -> grayscale 256x256. PET (pseudo-colour) -> 256x256 BGR -> YCrCb; the fusion runs on
MRI + PET's Y channel, and the fused Y is recombined with PET's Cr/Cb into a colour image.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

SIZE = 256
MAX_BYTES = 10 * 1024 * 1024  # same limit as result uploads (§9.5)
# Decompression-bomb guard: a small file can declare a huge canvas. The header is read
# first and anything larger is refused before decoding (same limit as the server's upload
# check, server/src/services/tests/files.ts MAX_IMAGE_SIDE).
MAX_SIDE = 4096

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


class ImageDimensionsTooLarge(ImageError):
    code = "IMAGE_TOO_LARGE"


def sniff(data: bytes) -> str | None:
    if data.startswith(PNG_MAGIC):
        return "png"
    if data.startswith(JPEG_MAGIC):
        return "jpg"
    return None


def _png_size(data: bytes) -> tuple[int, int] | None:
    # Signature (8) + IHDR length (4) + b"IHDR" (4) + width (4) + height (4).
    if len(data) < 24 or data[12:16] != b"IHDR":
        return None
    return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")


# Start-of-frame markers carry the size; C4 (DHT), C8 (JPG) and CC (DAC) do not.
_SOF = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}


def _jpeg_size(data: bytes) -> tuple[int, int] | None:
    i, n = 2, len(data)
    while i + 4 <= n:
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker == 0xFF:  # fill byte
            i += 1
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD8:  # markers without a length
            i += 2
            continue
        if marker in (0xD9, 0xDA):  # end of image / start of scan before any frame header
            return None
        length = int.from_bytes(data[i + 2:i + 4], "big")
        if length < 2:
            return None
        if marker in _SOF:
            if i + 9 > n:
                return None
            return int.from_bytes(data[i + 7:i + 9], "big"), int.from_bytes(data[i + 5:i + 7], "big")
        i += 2 + length
    return None


def image_size(data: bytes) -> tuple[int, int] | None:
    """(width, height) from the PNG/JPEG header without decoding; None if it can't be read."""
    kind = sniff(data)
    if kind == "png":
        return _png_size(data)
    if kind == "jpg":
        return _jpeg_size(data)
    return None


def decode_image(data: bytes, field: str, *, grayscale: bool) -> np.ndarray:
    """Decode PNG/JPEG bytes. Raises an ImageError with a message a person can act on."""
    if len(data) == 0:
        raise UnreadableImage(field, "the file is empty. Upload a PNG or JPG image.")
    if len(data) > MAX_BYTES:
        raise ImageTooLarge(field, "the file is larger than 10 MB.")
    if sniff(data) is None:
        raise UnsupportedImage(field, "only PNG or JPG images can be fused.")
    size = image_size(data)
    if size is None or size[0] == 0 or size[1] == 0:
        raise UnreadableImage(field, "the image could not be read. It may be damaged.")
    if size[0] > MAX_SIDE or size[1] > MAX_SIDE:
        raise ImageDimensionsTooLarge(
            field, f"the image is {size[0]}×{size[1]} pixels; the limit is {MAX_SIDE}×{MAX_SIDE}."
        )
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


def pad_to_square(img: np.ndarray) -> np.ndarray:
    """Centre the image on a black square canvas (the viewer's object-fit: contain does the same)."""
    h, w = img.shape[:2]
    if h == w:
        return img
    side = max(h, w)
    top, left = (side - h) // 2, (side - w) // 2
    return cv2.copyMakeBorder(
        img, top, side - h - top, left, side - w - left, cv2.BORDER_CONSTANT, value=0
    )


def to_model_size(img: np.ndarray) -> np.ndarray:
    return cv2.resize(pad_to_square(img), (SIZE, SIZE), interpolation=cv2.INTER_AREA)


def prepare_pair(mri_gray: np.ndarray, pet_bgr: np.ndarray) -> PreparedPair:
    mri = to_model_size(mri_gray)
    pet = to_model_size(pet_bgr)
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
