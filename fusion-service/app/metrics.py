"""Fusion quality metrics (PRD §10.5), numpy/OpenCV only.

All metrics are computed on 8-bit luminance: the fused Y channel against the MRI and the PET Y
channel (the two images the model actually fused).

- entropy:  Shannon entropy of the fused image, bits (0..8). Higher = more detail.
- ssim:     mean of SSIM(F, MRI) and SSIM(F, PET) (Wang et al. 2004, Gaussian 11x11, sigma 1.5).
- mutualInformation: MI(F, MRI) + MI(F, PET), bits, 256-bin joint histograms. The usual fusion
            convention is the sum, so it is not bounded to 0..1.
- qabf:     Xydeas & Petrovic edge-preservation metric (Sobel, standard constants), 0..1.
"""

from __future__ import annotations

import cv2
import numpy as np

_EPS = 1e-12


def _u8(img: np.ndarray) -> np.ndarray:
    if img.dtype != np.uint8:
        raise ValueError("metrics expect uint8 images")
    if img.ndim != 2:
        raise ValueError("metrics expect single-channel images")
    return img


def entropy(img: np.ndarray) -> float:
    hist = np.bincount(_u8(img).ravel(), minlength=256).astype(np.float64)
    p = hist / hist.sum()
    p = p[p > 0]
    return float(-(p * np.log2(p)).sum()) + 0.0  # + 0.0 turns -0.0 into 0.0


def ssim(a: np.ndarray, b: np.ndarray) -> float:
    a = _u8(a).astype(np.float64)
    b = _u8(b).astype(np.float64)
    c1 = (0.01 * 255) ** 2
    c2 = (0.03 * 255) ** 2

    def blur(x: np.ndarray) -> np.ndarray:
        return cv2.GaussianBlur(x, (11, 11), 1.5)

    mu_a, mu_b = blur(a), blur(b)
    var_a = blur(a * a) - mu_a**2
    var_b = blur(b * b) - mu_b**2
    cov = blur(a * b) - mu_a * mu_b
    num = (2 * mu_a * mu_b + c1) * (2 * cov + c2)
    den = (mu_a**2 + mu_b**2 + c1) * (var_a + var_b + c2)
    return float((num / den).mean())


def mutual_information(a: np.ndarray, b: np.ndarray) -> float:
    joint = np.histogram2d(_u8(a).ravel(), _u8(b).ravel(), bins=256, range=[[0, 256], [0, 256]])[0]
    pxy = joint / joint.sum()
    px = pxy.sum(axis=1, keepdims=True)
    py = pxy.sum(axis=0, keepdims=True)
    nz = pxy > 0
    return float((pxy[nz] * np.log2(pxy[nz] / (px @ py)[nz])).sum()) + 0.0


# Xydeas & Petrovic (2000) constants.
_TG, _KG, _DG = 0.9994, -15.0, 0.5
_TA, _KA, _DA = 0.9879, -22.0, 0.8
_L = 1.0


def _sobel(img: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    x = img.astype(np.float64)
    gx = cv2.Sobel(x, cv2.CV_64F, 1, 0, ksize=3)
    gy = cv2.Sobel(x, cv2.CV_64F, 0, 1, ksize=3)
    g = np.sqrt(gx * gx + gy * gy)
    alpha = np.arctan(gy / (gx + _EPS))  # edge orientation in (-pi/2, pi/2)
    return g, alpha


def _edge_preservation(gs, as_, gf, af) -> np.ndarray:
    hi = np.maximum(gs, gf)
    rel_g = np.where(hi > 0, np.minimum(gs, gf) / np.maximum(hi, _EPS), 0.0)
    d = np.abs(as_ - af)
    d = np.where(d > np.pi / 2, np.pi - d, d)  # orientations are modulo pi
    rel_a = 1.0 - d / (np.pi / 2)
    qg = _TG / (1.0 + np.exp(_KG * (rel_g - _DG)))
    qa = _TA / (1.0 + np.exp(_KA * (rel_a - _DA)))
    return qg * qa


def qabf(a: np.ndarray, b: np.ndarray, f: np.ndarray) -> float:
    ga, aa = _sobel(_u8(a))
    gb, ab = _sobel(_u8(b))
    gf, af = _sobel(_u8(f))
    wa, wb = ga**_L, gb**_L
    total = (wa + wb).sum()
    if total <= 0:
        return 0.0
    q = (_edge_preservation(ga, aa, gf, af) * wa + _edge_preservation(gb, ab, gf, af) * wb).sum()
    return float(q / total)


def all_metrics(mri: np.ndarray, pet_y: np.ndarray, fused_y: np.ndarray) -> dict[str, float]:
    return {
        "entropy": round(entropy(fused_y), 4),
        "ssim": round((ssim(fused_y, mri) + ssim(fused_y, pet_y)) / 2, 4),
        "mutualInformation": round(mutual_information(fused_y, mri) + mutual_information(fused_y, pet_y), 4),
        "qabf": round(qabf(mri, pet_y, fused_y), 4),
    }
