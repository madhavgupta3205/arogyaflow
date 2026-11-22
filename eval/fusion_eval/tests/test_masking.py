import numpy as np
import pytest

from app.masking import DEFAULT_THRESHOLD, SENSITIVITY_THRESHOLDS, apply_mask, background_mask


def test_default_threshold_is_in_the_sensitivity_set():
    assert DEFAULT_THRESHOLD == 10
    assert DEFAULT_THRESHOLD in SENSITIVITY_THRESHOLDS


def test_mask_needs_both_sources_dark():
    mri = np.array([[0, 0, 200, 200]], np.uint8)
    pet = np.array([[0, 200, 0, 200]], np.uint8)
    assert background_mask(mri, pet, 10).tolist() == [[True, False, False, False]]


def test_threshold_edges_are_inclusive():
    mri = np.array([[9, 10, 11]], np.uint8)
    pet = np.zeros((1, 3), np.uint8)
    assert background_mask(mri, pet, 10).tolist() == [[True, True, False]]
    assert background_mask(mri, pet, 0).tolist() == [[False, False, False]]
    assert background_mask(np.zeros((1, 2), np.uint8), np.zeros((1, 2), np.uint8), 0).all()


def test_apply_mask_zeroes_only_masked_pixels_and_keeps_input():
    fused = np.array([[14, 15, 200]], np.uint8)
    mask = np.array([[True, False, False]])
    out = apply_mask(fused, mask)
    assert out.tolist() == [[0, 15, 200]]
    assert out.dtype == np.uint8
    assert fused.tolist() == [[14, 15, 200]]  # not mutated


def test_black_on_black_pair_masks_everything():
    z = np.zeros((4, 4), np.uint8)
    fused = np.full((4, 4), 14, np.uint8)  # SwinFusion-style grey background
    assert apply_mask(fused, background_mask(z, z)).max() == 0


def test_same_mask_for_every_method():
    rng = np.random.default_rng(0)
    mri = rng.integers(0, 30, (8, 8), dtype=np.uint8)
    pet = rng.integers(0, 30, (8, 8), dtype=np.uint8)
    mask = background_mask(mri, pet)
    avg = ((mri.astype(float) + pet) / 2).round().astype(np.uint8)
    mx = np.maximum(mri, pet)
    for fused in (avg, mx):
        out = apply_mask(fused, mask)
        assert (out[mask] == 0).all()
        assert (out[~mask] == fused[~mask]).all()


@pytest.mark.parametrize("bad", [-1, 256])
def test_threshold_range(bad):
    z = np.zeros((2, 2), np.uint8)
    with pytest.raises(ValueError):
        background_mask(z, z, bad)


def test_shape_checks():
    with pytest.raises(ValueError):
        background_mask(np.zeros((2, 2), np.uint8), np.zeros((2, 3), np.uint8))
    with pytest.raises(ValueError):
        apply_mask(np.zeros((2, 2), np.uint8), np.zeros((3, 2), bool))
    with pytest.raises(ValueError):
        background_mask(np.zeros((2, 2, 3), np.uint8), np.zeros((2, 2, 3), np.uint8))
