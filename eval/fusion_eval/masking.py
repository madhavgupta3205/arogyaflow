"""Background mask for the fusion evaluation (numpy only, so both venvs can import it).

SwinFusion leaves the background dark grey instead of black. Raw metrics then compare that
grey against the sources' black, which costs SSIM and MI on 30-65% of the image. The masked
variant sets the fused pixel to 0 wherever BOTH sources are near black, and does it the same
way for every method. Only the fused image is masked; the sources are left as they are.
"""

from __future__ import annotations

import numpy as np

# 8-bit luminance at or below this counts as "near black" in both the MRI and the PET Y channel.
DEFAULT_THRESHOLD = 10
# Sensitivity check: pure black only, and a looser cut.
SENSITIVITY_THRESHOLDS = (0, 10, 20)


def background_mask(mri: np.ndarray, pet_y: np.ndarray, threshold: int = DEFAULT_THRESHOLD) -> np.ndarray:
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
