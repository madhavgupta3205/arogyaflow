"""Background mask (numpy only, so the fusion service and eval/.venv can both import it).

SwinFusion leaves the background dark grey instead of black. The mask sets the fused luminance to
0 wherever BOTH sources are near black, the same way for every method, after fusion and before
colour is recombined (eval/fusion_eval/REPORT.md). Only the fused image is masked; the sources are
left as they are. The live service always uses BACKGROUND_THRESHOLD; the evaluation also scores
the unmasked output and the sensitivity thresholds.
"""

from __future__ import annotations

import numpy as np

# 8-bit luminance at or below this counts as "near black" in both the MRI and the PET Y channel.
BACKGROUND_THRESHOLD = 10
DEFAULT_THRESHOLD = BACKGROUND_THRESHOLD  # name used by the evaluation
# Sensitivity check in the evaluation: pure black only, and a looser cut.
SENSITIVITY_THRESHOLDS = (0, 10, 20)


def background_mask(mri: np.ndarray, pet_y: np.ndarray, threshold: int = BACKGROUND_THRESHOLD) -> np.ndarray:
    """True where MRI and PET luminance are both <= threshold."""
    if mri.shape != pet_y.shape:
        raise ValueError(f"shape mismatch: {mri.shape} vs {pet_y.shape}")
    if mri.ndim != 2:
        raise ValueError("background_mask expects single-channel images")
    if not 0 <= threshold <= 255:
        raise ValueError("threshold must be in 0..255")
    return (mri <= threshold) & (pet_y <= threshold)


def apply_mask(fused_y: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """A copy of fused_y with the masked pixels set to 0 (input is not changed, dtype is kept)."""
    if fused_y.shape != mask.shape:
        raise ValueError(f"shape mismatch: {fused_y.shape} vs {mask.shape}")
    out = fused_y.copy()
    out[mask] = 0
    return out


def mask_background(
    fused_y: np.ndarray, mri: np.ndarray, pet_y: np.ndarray, threshold: int = BACKGROUND_THRESHOLD
) -> np.ndarray:
    """The service's post-processing step: fused_y with the shared background set to 0."""
    return apply_mask(fused_y, background_mask(mri, pet_y, threshold))
