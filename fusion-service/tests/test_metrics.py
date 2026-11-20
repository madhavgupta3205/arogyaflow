import numpy as np
import pytest

from app.metrics import all_metrics, entropy, mutual_information, qabf, ssim

RNG = np.random.default_rng(7)


def ramp() -> np.ndarray:
    return np.tile(np.arange(256, dtype=np.uint8), (16, 1))  # every level exactly 16 times


def noise(shape=(64, 64)) -> np.ndarray:
    return RNG.integers(0, 256, size=shape, dtype=np.uint8)


def test_entropy_constant_is_zero():
    assert entropy(np.full((32, 32), 77, np.uint8)) == 0.0


def test_entropy_uniform_256_levels_is_8_bits():
    assert entropy(ramp()) == pytest.approx(8.0)


def test_entropy_two_equal_levels_is_1_bit():
    img = np.zeros((10, 10), np.uint8)
    img[:5] = 255
    assert entropy(img) == pytest.approx(1.0)


def test_ssim_identical_is_one():
    x = noise()
    assert ssim(x, x) == pytest.approx(1.0)


def test_ssim_lower_for_different_images_and_in_range():
    x, y = noise(), noise()
    s = ssim(x, y)
    assert -1.0 <= s < 0.2


def test_mi_of_image_with_itself_equals_its_entropy():
    x = noise((128, 128))
    assert mutual_information(x, x) == pytest.approx(entropy(x), abs=1e-9)


def test_mi_of_independent_constant_is_zero():
    assert mutual_information(noise(), np.zeros((64, 64), np.uint8)) == pytest.approx(0.0, abs=1e-12)


def test_qabf_perfect_fusion_reaches_metric_maximum():
    # F = A = B keeps every edge: Q = Tg/(1+e^(kg*0.5)) * Ta/(1+e^(ka*0.2)) ≈ 0.975, the metric's ceiling.
    x = noise()
    q = qabf(x, x, x)
    assert q == pytest.approx(0.9748, abs=1e-3)


def test_qabf_flat_fusion_keeps_no_edges():
    a, b = noise(), noise()
    # The sigmoid never reaches exactly 0, so "no edges kept" is ~1e-4.
    assert qabf(a, b, np.full_like(a, 128)) < 1e-3


def test_qabf_no_edges_in_sources_is_zero():
    flat = np.full((32, 32), 9, np.uint8)
    assert qabf(flat, flat, noise((32, 32))) == 0.0


def test_all_metrics_keys_and_ranges():
    a, b = noise(), noise()
    f = ((a.astype(int) + b) // 2).astype(np.uint8)
    m = all_metrics(a, b, f)
    assert set(m) == {"entropy", "ssim", "mutualInformation", "qabf"}
    assert 0 <= m["entropy"] <= 8
    assert -1 <= m["ssim"] <= 1
    assert m["mutualInformation"] >= 0
    assert 0 <= m["qabf"] <= 1


def test_metrics_reject_colour_or_float_input():
    with pytest.raises(ValueError):
        entropy(np.zeros((4, 4, 3), np.uint8))
    with pytest.raises(ValueError):
        entropy(np.zeros((4, 4), np.float32))
