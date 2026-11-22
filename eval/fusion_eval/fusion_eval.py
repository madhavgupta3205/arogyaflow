"""Offline fusion evaluation (PRD §10.7, §25.4), step 1 of 2. Runs in fusion-service/.venv.

For every MRI-PET pair in datasets/fusion it runs SwinFusion, averaging and maximum selection
through the fusion service's own code (fusion-service/app: decode, §10.3 preprocessing, fusers,
recombination, §10.5 metrics), so the numbers describe the live service. Each method is scored
raw and with the background mask (fusion-service/app/masking.py) at several thresholds. The fusers
are called directly, so "raw" is the unmasked fuser output; the live service's /fuse adds the mask
at the default threshold, which equals the "masked, 10" variant here.

Writes results/per_pair.csv, results/run_info.json and results/examples/ (the grid's images).
Step 2 (summarize.py, eval/.venv) computes the tables, the tests and the grid.

Usage: npm run eval:fusion   (or fusion-service/.venv/bin/python eval/fusion_eval/fusion_eval.py)
"""

from __future__ import annotations

import csv
import json
import os
import platform
import re
import subprocess
import sys
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "fusion-service"))

from app.fusers import average_fuse, SwinFusionFuser  # noqa: E402
from app.masking import SENSITIVITY_THRESHOLDS, apply_mask, background_mask  # noqa: E402
from app.metrics import all_metrics  # noqa: E402
from app.preprocess import decode_image, encode_png, prepare_pair, recombine  # noqa: E402

DATASET = REPO / "datasets" / "fusion"
RESULTS = HERE / "results"
EXAMPLES = RESULTS / "examples"
# The grid's 4 pairs, one or more from each of the three AANLIB scan series (25xxx, 30xxx, 41xxx).
EXAMPLE_PAIRS = ("25015", "25063", "30066", "41054")
METRIC_KEYS = ("entropy", "ssim", "mutualInformation", "qabf")
FIELDS = ["pair", "method", "variant", "threshold", "mask_fraction", *METRIC_KEYS, "ms"]


def max_fuse(mri: np.ndarray, pet_y: np.ndarray) -> np.ndarray:
    """Baseline (§10.2 'optionally maximum selection'): the brighter of the two pixels.
    Defined here only; the live service has no max method."""
    return np.maximum(mri, pet_y)


def run_method(fuse: Callable[[np.ndarray, np.ndarray], np.ndarray], mri_raw: np.ndarray, pet_raw: np.ndarray):
    """Same steps and timing window as the service's POST /fuse `ms`
    (preprocessing + fusion + recombination + PNG encoding; decoding is outside), but without the
    service's background mask: fused_y is the raw fuser output, masked per variant by the caller."""
    t0 = time.perf_counter()
    pair = prepare_pair(mri_raw, pet_raw)
    fused_y = fuse(pair.mri, pair.pet_y)
    fused = recombine(fused_y, pair.pet_ycrcb)
    encode_png(fused)
    ms = (time.perf_counter() - t0) * 1000
    return pair, fused_y, fused, ms


def _sysctl(key: str) -> str:
    try:
        return subprocess.run(["sysctl", "-n", key], capture_output=True, text=True, check=True).stdout.strip()
    except Exception:  # not macOS
        return ""


def main() -> None:
    mri_dir, pet_dir = DATASET / "MRI", DATASET / "PET"
    ids = sorted(p.stem for p in mri_dir.glob("*.png") if (pet_dir / p.name).exists())
    if not ids:
        sys.exit(f"No pairs found in {DATASET} (run fusion-service/scripts/download_dataset.sh)")
    RESULTS.mkdir(exist_ok=True)
    EXAMPLES.mkdir(exist_ok=True)

    load_before = os.getloadavg()[0]
    t0 = time.perf_counter()
    model = SwinFusionFuser()  # loads the weights once and runs its own warm-up, like the service
    load_s = time.perf_counter() - t0
    print(f"SwinFusion loaded on {model.device} in {load_s:.1f} s (incl. warm-up); {len(ids)} pairs")

    methods: dict[str, Callable[[np.ndarray, np.ndarray], np.ndarray]] = {
        "swinfusion": model.fuse,
        "average": average_fuse,
        "max": max_fuse,
    }
    rows: list[dict] = []
    for pid in ids:
        mri_raw = decode_image((mri_dir / f"{pid}.png").read_bytes(), "mri", grayscale=True)
        pet_raw = decode_image((pet_dir / f"{pid}.png").read_bytes(), "pet", grayscale=False)
        for name, fuse in methods.items():
            pair, fused_y, fused, ms = run_method(fuse, mri_raw, pet_raw)
            base = {"pair": pid, "method": name, "ms": round(ms, 2)}
            rows.append({**base, "variant": "raw", "threshold": "", "mask_fraction": "",
                         **all_metrics(pair.mri, pair.pet_y, fused_y)})
            for t in SENSITIVITY_THRESHOLDS:
                mask = background_mask(pair.mri, pair.pet_y, t)
                rows.append({**base, "variant": "masked", "threshold": t,
                             "mask_fraction": round(float(mask.mean()), 4),
                             **all_metrics(pair.mri, pair.pet_y, apply_mask(fused_y, mask))})
            if pid in EXAMPLE_PAIRS:
                cv2.imwrite(str(EXAMPLES / f"{pid}_{name}.png"), fused)
                cv2.imwrite(str(EXAMPLES / f"{pid}_mri.png"), pair.mri)
                cv2.imwrite(str(EXAMPLES / f"{pid}_pet.png"), pair.pet_bgr)
        sw = next(r for r in rows if r["pair"] == pid and r["method"] == "swinfusion")
        print(f"  {pid}: SwinFusion {sw['ms']:.0f} ms")

    with (RESULTS / "per_pair.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)

    import torch

    info = {
        "date": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "pairs": len(ids),
        "device": model.device,
        "model_load_and_warmup_s": round(load_s, 2),
        "chip": _sysctl("machdep.cpu.brand_string") or platform.processor(),
        "ram_gb": round(int(_sysctl("hw.memsize") or 0) / 2**30, 1),
        "os": f"{platform.system()} {platform.release()}",
        "python": platform.python_version(),
        "torch": torch.__version__,
        "load_average_1min": {"start": round(load_before, 2), "end": round(os.getloadavg()[0], 2)},
        "example_pairs": list(EXAMPLE_PAIRS),
        "thresholds": list(SENSITIVITY_THRESHOLDS),
    }
    # Short arrays on one line, as Prettier formats JSON (keeps `npm run format:check` clean).
    text = re.sub(r"\[\s+([^\[\]{}]*?)\s+\]", lambda m: "[" + ", ".join(x.strip() for x in m.group(1).split(",")) + "]",
                  json.dumps(info, indent=2))
    (RESULTS / "run_info.json").write_text(text + "\n")
    print(f"Wrote {RESULTS / 'per_pair.csv'} ({len(rows)} rows) and run_info.json")


if __name__ == "__main__":
    main()
