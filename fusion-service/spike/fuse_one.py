"""Fusion spike: fuse ONE MRI-PET pair with SwinFusion and with the averaging baseline.

Usage: python spike/fuse_one.py <mri.png> <pet.png> <out_dir> [--device cpu|mps]
Follows PRD §10.3: MRI grayscale, PET RGB -> YCbCr, fuse MRI with PET's Y, put Cb/Cr back.
"""
import argparse
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "vendor" / "swinfusion"))
from network_swinfusion1 import SwinFusion  # noqa: E402

WEIGHTS = ROOT / "weights" / "swinfusion_pet_mri.pth"
WINDOW = 8
SIZE = 256


def pick_device(requested: str | None) -> torch.device:
    if requested:
        return torch.device(requested)
    return torch.device("mps" if torch.backends.mps.is_available() else "cpu")


def load_model(device: torch.device) -> SwinFusion:
    # Same hyper-parameters as upstream test_swinfusion.py / PET-MRI training options.
    model = SwinFusion(upscale=1, in_chans=1, img_size=128, window_size=WINDOW, img_range=1.0,
                       depths=[6, 6, 6, 6], embed_dim=60, num_heads=[6, 6, 6, 6], mlp_ratio=2,
                       upsampler=None, resi_connection="1conv")
    state = torch.load(WEIGHTS, map_location="cpu", weights_only=True)
    state = state.get("params", state)
    model.load_state_dict(state, strict=True)
    return model.eval().to(device)


def read_pair(mri_path: Path, pet_path: Path):
    mri = cv2.imread(str(mri_path), cv2.IMREAD_GRAYSCALE)
    pet_bgr = cv2.imread(str(pet_path), cv2.IMREAD_COLOR)
    if mri is None or pet_bgr is None:
        raise SystemExit("could not read input images")
    mri = cv2.resize(mri, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    pet_bgr = cv2.resize(pet_bgr, (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    pet_ycrcb = cv2.cvtColor(pet_bgr, cv2.COLOR_BGR2YCrCb)  # channels: Y, Cr, Cb
    return mri, pet_bgr, pet_ycrcb


def recombine(fused_y: np.ndarray, pet_ycrcb: np.ndarray) -> np.ndarray:
    out = pet_ycrcb.copy()
    out[..., 0] = fused_y
    return cv2.cvtColor(out, cv2.COLOR_YCrCb2BGR)


def to_tensor(img_u8: np.ndarray, device: torch.device) -> torch.Tensor:
    return torch.from_numpy(img_u8.astype(np.float32) / 255.0)[None, None].to(device)


def pad_reflect(t: torch.Tensor) -> torch.Tensor:
    # Upstream trick: mirror-pad so H and W are multiples of the window size.
    _, _, h, w = t.shape
    hp = (h // WINDOW + 1) * WINDOW - h
    wp = (w // WINDOW + 1) * WINDOW - w
    t = torch.cat([t, torch.flip(t, [2])], 2)[:, :, : h + hp, :]
    return torch.cat([t, torch.flip(t, [3])], 3)[:, :, :, : w + wp]


@torch.no_grad()
def fuse_model(model, mri: np.ndarray, pet_y: np.ndarray, device: torch.device):
    a, b = pad_reflect(to_tensor(mri, device)), pad_reflect(to_tensor(pet_y, device))
    model(a, b)  # warm-up (first MPS call compiles kernels)
    if device.type == "mps":
        torch.mps.synchronize()
    t0 = time.perf_counter()
    out = model(a, b)
    if device.type == "mps":
        torch.mps.synchronize()
    ms = (time.perf_counter() - t0) * 1000
    y = out[0, 0, : mri.shape[0], : mri.shape[1]].clamp(0, 1).cpu().numpy()
    return (y * 255.0).round().astype(np.uint8), ms


def fuse_average(mri: np.ndarray, pet_y: np.ndarray) -> np.ndarray:
    return ((mri.astype(np.float32) + pet_y.astype(np.float32)) / 2).round().astype(np.uint8)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("mri", type=Path)
    ap.add_argument("pet", type=Path)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("--device", choices=["cpu", "mps"])
    args = ap.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    device = pick_device(args.device)
    print(f"torch {torch.__version__}, device: {device}")
    model = load_model(device)
    print(f"weights loaded (strict): {WEIGHTS.name}, "
          f"{sum(p.numel() for p in model.parameters()) / 1e6:.2f} M parameters")

    mri, pet_bgr, pet_ycrcb = read_pair(args.mri, args.pet)
    pet_y = pet_ycrcb[..., 0]

    model_y, ms = fuse_model(model, mri, pet_y, device)
    fused_model = recombine(model_y, pet_ycrcb)
    fused_avg = recombine(fuse_average(mri, pet_y), pet_ycrcb)
    print(f"SwinFusion inference: {ms:.0f} ms on {device}")

    cv2.imwrite(str(args.out_dir / "fused_swinfusion.png"), fused_model)
    cv2.imwrite(str(args.out_dir / "fused_average.png"), fused_avg)
    grid = np.hstack([cv2.cvtColor(mri, cv2.COLOR_GRAY2BGR), pet_bgr, fused_model, fused_avg])
    for i, label in enumerate(["MRI", "PET", "SwinFusion", "Average"]):
        cv2.putText(grid, label, (i * SIZE + 6, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5,
                    (255, 255, 255), 1, cv2.LINE_AA)
    cv2.imwrite(str(args.out_dir / "grid.png"), grid)
    print(f"saved fused_swinfusion.png, fused_average.png, grid.png to {args.out_dir}")


if __name__ == "__main__":
    main()
