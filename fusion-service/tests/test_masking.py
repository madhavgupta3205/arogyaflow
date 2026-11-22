"""Background mask in the live service (eval/fusion_eval/REPORT.md recommendation)."""

import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.masking import BACKGROUND_THRESHOLD, NEUTRAL_CHROMA, background_mask, mask_background, neutralise_chroma
from app.metrics import all_metrics
from app.preprocess import SIZE, decode_image, prepare_pair, recombine
from tests.conftest import png_bytes

GREY = 14  # SwinFusion-style dark-grey background


def head_pair():
    """256x256 MRI and PET: a bright 'head' disc on pure black, plus a dim ring at the threshold."""
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    r = np.hypot(xx - SIZE / 2, yy - SIZE / 2)
    mri = np.where(r < 80, 180, 0).astype(np.uint8)
    mri[(r >= 100) & (r < 104)] = BACKGROUND_THRESHOLD + 1  # just above the cut: not background
    pet_y = np.where(r < 60, 120, 0).astype(np.uint8)
    return mri, pet_y, r


def test_threshold_is_10():
    assert BACKGROUND_THRESHOLD == 10


def test_background_becomes_zero_and_brain_is_unchanged():
    mri, pet_y, r = head_pair()
    fused = np.full_like(mri, GREY)
    fused[r < 80] = 200
    out = mask_background(fused, mri, pet_y)
    background = (mri <= BACKGROUND_THRESHOLD) & (pet_y <= BACKGROUND_THRESHOLD)
    assert background.any() and (~background).any()
    assert (out[background] == 0).all()
    assert (out[~background] == fused[~background]).all()
    assert (out[(r >= 100) & (r < 104)] == GREY).all()  # luminance 11 in the MRI keeps the pixel
    assert out.dtype == np.uint8 and out.shape == fused.shape


def test_inputs_are_not_mutated():
    mri, pet_y, _ = head_pair()
    fused = np.full_like(mri, GREY)
    copies = [a.copy() for a in (fused, mri, pet_y)]
    mask_background(fused, mri, pet_y)
    for before, after in zip(copies, (fused, mri, pet_y)):
        assert np.array_equal(before, after)


def test_only_one_dark_source_is_not_background():
    mri = np.array([[0, 0, 200]], np.uint8)
    pet = np.array([[0, 200, 0]], np.uint8)
    assert mask_background(np.full((1, 3), GREY, np.uint8), mri, pet).tolist() == [[0, GREY, GREY]]


class GreyFuser:
    """Fills the background grey like SwinFusion does; brain pixels get max(MRI, PET)."""

    name = "grey-model"
    device = "cpu"

    def fuse(self, mri, pet_y):
        return np.maximum(np.maximum(mri, pet_y), GREY).astype(np.uint8)


@pytest.mark.parametrize("method", ["model", "average"])
def test_fuse_endpoint_masks_every_method_and_scores_the_masked_image(method):
    mri, pet_y, _ = head_pair()
    pet_bgr = cv2.cvtColor(pet_y, cv2.COLOR_GRAY2BGR)
    with TestClient(create_app(GreyFuser)) as c:
        r = c.post(
            "/fuse",
            files={"mri": ("m.png", png_bytes(mri), "image/png"), "pet": ("p.png", png_bytes(pet_bgr), "image/png")},
            data={"method": method},
        )
    assert r.status_code == 200, r.text
    body = r.json()
    img = cv2.imdecode(np.frombuffer(base64.b64decode(body["fusedImageBase64"]), np.uint8), cv2.IMREAD_COLOR)
    background = (mri <= BACKGROUND_THRESHOLD) & (pet_y <= BACKGROUND_THRESHOLD)
    assert (img[background] == 0).all()  # black, not grey
    assert (img[~background].max(axis=1) > 0).all()

    # Metrics are computed on the masked luminance (what the doctor sees).
    pair = prepare_pair(decode_image(png_bytes(mri), "mri", grayscale=True),
                        decode_image(png_bytes(pet_bgr), "pet", grayscale=False))
    raw = GreyFuser().fuse(pair.mri, pair.pet_y) if method == "model" else \
        ((pair.mri.astype(np.float32) + pair.pet_y) / 2).round().astype(np.uint8)
    assert body["metrics"] == all_metrics(pair.mri, pair.pet_y, mask_background(raw, pair.mri, pair.pet_y))
    if method == "model":
        assert body["metrics"] != all_metrics(pair.mri, pair.pet_y, raw)


def coloured_head_pair():
    """MRI and a colour PET whose background is the colour map's dark blue (Y <= 10, strong Cb)."""
    mri, _, r = head_pair()
    pet = np.zeros((SIZE, SIZE, 3), np.uint8)
    pet[r >= 80] = (90, 0, 0)  # BGR dark blue: Y ~ 10, so it counts as background
    pet[r < 60] = (0, 80, 255)  # bright orange uptake inside the head
    return mri, pet


def test_neutralise_chroma_only_touches_masked_cr_cb():
    mri, pet = coloured_head_pair()
    ycrcb = cv2.cvtColor(pet, cv2.COLOR_BGR2YCrCb)
    before = ycrcb.copy()
    mask = background_mask(mri, ycrcb[..., 0])
    out = neutralise_chroma(ycrcb, mask)
    assert np.array_equal(ycrcb, before)  # input not mutated
    assert (out[mask, 1:] == NEUTRAL_CHROMA).all()
    assert np.array_equal(out[..., 0], ycrcb[..., 0])
    assert np.array_equal(out[~mask], ycrcb[~mask])


def test_masked_pixels_recombine_to_exact_black():
    mri, pet = coloured_head_pair()
    ycrcb = cv2.cvtColor(pet, cv2.COLOR_BGR2YCrCb)
    pet_y = ycrcb[..., 0]
    mask = background_mask(mri, pet_y)
    fused_y = mask_background(np.full_like(mri, GREY), mri, pet_y)
    assert mask.any()
    # Luminance alone isn't enough: the PET's blue chroma survives recombination.
    assert recombine(fused_y, ycrcb)[mask].max() > 0
    img = recombine(fused_y, neutralise_chroma(ycrcb, mask))
    assert (img[mask] == 0).all()


@pytest.mark.parametrize("method", ["model", "average"])
def test_fuse_endpoint_background_is_exact_black_with_a_coloured_pet(method):
    mri, pet = coloured_head_pair()
    with TestClient(create_app(GreyFuser)) as c:
        r = c.post(
            "/fuse",
            files={"mri": ("m.png", png_bytes(mri), "image/png"), "pet": ("p.png", png_bytes(pet), "image/png")},
            data={"method": method},
        )
    assert r.status_code == 200, r.text
    img = cv2.imdecode(np.frombuffer(base64.b64decode(r.json()["fusedImageBase64"]), np.uint8), cv2.IMREAD_COLOR)
    pair = prepare_pair(decode_image(png_bytes(mri), "mri", grayscale=True),
                        decode_image(png_bytes(pet), "pet", grayscale=False))
    mask = background_mask(pair.mri, pair.pet_y)
    assert mask.mean() > 0.5
    assert (img[mask] == 0).all()  # exactly (0, 0, 0)
    assert (img[~mask].max(axis=1) > 0).all()  # the head keeps its colour
