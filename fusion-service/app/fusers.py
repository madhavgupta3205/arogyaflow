"""Fusion methods: SwinFusion (PRD §10.2, confirmed in the Day 0 spike) and the averaging baseline."""

from __future__ import annotations

import os
import sys
import threading
import warnings
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS = ROOT / "weights" / "swinfusion_pet_mri.pth"
WINDOW = 8
MODEL_NAME = "swinfusion"
AVERAGE_NAME = "average"


def average_fuse(mri: np.ndarray, pet_y: np.ndarray) -> np.ndarray:
    """Baseline: pixel-wise mean of MRI and PET luminance."""
    return ((mri.astype(np.float32) + pet_y.astype(np.float32)) / 2).round().astype(np.uint8)


def pick_device(requested: str | None = None) -> str:
    """Apple MPS if available, else CPU. FUSION_DEVICE=cpu|mps overrides."""
    import torch

    wanted = requested or os.environ.get("FUSION_DEVICE")
    if wanted:
        return wanted
    return "mps" if torch.backends.mps.is_available() else "cpu"


class SwinFusionFuser:
    """Loads the network and weights once; one inference at a time (8 GB Mac shared with Ollama)."""

    name = MODEL_NAME

    def __init__(self, device: str | None = None, weights: Path = WEIGHTS):
        import torch

        sys.path.insert(0, str(ROOT / "vendor" / "swinfusion"))
        # The vendored network imports timm.models.layers (deprecated) and calls
        # torch.meshgrid without `indexing`; both warnings are harmless upstream noise.
        warnings.filterwarnings("ignore", category=FutureWarning, module=r"timm\..*")
        warnings.filterwarnings("ignore", message=r"torch\.meshgrid", category=UserWarning)
        from network_swinfusion1 import SwinFusion  # type: ignore  # noqa: E402

        self._torch = torch
        self.device = pick_device(device)
        torch.set_grad_enabled(False)
        # Same hyper-parameters as upstream test_swinfusion.py / the PET-MRI training options.
        model = SwinFusion(
            upscale=1, in_chans=1, img_size=128, window_size=WINDOW, img_range=1.0,
            depths=[6, 6, 6, 6], embed_dim=60, num_heads=[6, 6, 6, 6], mlp_ratio=2,
            upsampler=None, resi_connection="1conv",
        )
        state = torch.load(weights, map_location="cpu", weights_only=True)
        state = state.get("params", state)
        model.load_state_dict(state, strict=True)
        self.model = model.eval().to(self.device)
        self._lock = threading.Lock()
        self.warm_up()

    def _to_tensor(self, img: np.ndarray):
        t = self._torch.from_numpy(img.astype(np.float32) / 255.0)[None, None]
        return t.to(self.device)

    def _pad(self, t):
        # Upstream trick: mirror-pad so H and W are multiples of the window size.
        torch = self._torch
        _, _, h, w = t.shape
        hp = (h // WINDOW + 1) * WINDOW - h
        wp = (w // WINDOW + 1) * WINDOW - w
        t = torch.cat([t, torch.flip(t, [2])], 2)[:, :, : h + hp, :]
        return torch.cat([t, torch.flip(t, [3])], 3)[:, :, :, : w + wp]

    def _sync(self) -> None:
        if self.device == "mps":
            self._torch.mps.synchronize()

    def warm_up(self) -> None:
        """First MPS call compiles kernels (~seconds); do it at startup, not on the first request."""
        z = np.zeros((256, 256), dtype=np.uint8)
        self.fuse(z, z)

    def fuse(self, mri: np.ndarray, pet_y: np.ndarray) -> np.ndarray:
        with self._lock, self._torch.no_grad():
            out = self.model(self._pad(self._to_tensor(mri)), self._pad(self._to_tensor(pet_y)))
            self._sync()
            y = out[0, 0, : mri.shape[0], : mri.shape[1]].clamp(0, 1).cpu().numpy()
            del out
            if self.device == "mps":
                self._torch.mps.empty_cache()
        return (y * 255.0).round().astype(np.uint8)
