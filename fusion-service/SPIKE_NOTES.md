# Fusion spike notes (PRD §10, Day 0)

## Decision for PRD §10.2
**SwinFusion, PET-MRI weights** — runs on the Mac (MPS), loads strictly, output looks correct.

## Model
- Repo: https://github.com/Linfeng-Tang/SwinFusion (commit ab8c9ee). Paper: Ma, Tang et al., IEEE/CAA JAS 9(7), 2022.
- Hybrid: CNN layers for local features + Swin Transformer (self- and cross-attention) for long-range / cross-modal features.
- Weights: `Model/Medical_Fusion-PET-MRI/.../10000_E.pth` (55 MB) -> `weights/swinfusion_pet_mri.pth` (gitignored).
  Loads with `torch.load(weights_only=True)` and `strict=True`. ~0.97 M parameters.
- Only `models/network_swinfusion1.py` is needed (vendored in `vendor/swinfusion/`); it needs `timm`.
- Input: MRI (1 ch) + PET Y channel (1 ch) in [0,1], mirror-padded to a multiple of 8. Output: fused Y.
- Upstream `test_swinfusion.py` is not Mac-ready (CUDA env vars, `import cgi` breaks on Python 3.13) -> own script, Python 3.11.

## Data
- Harvard Whole Brain Atlas site is up but browse-only (no bulk download).
- Used the standard pre-aligned 256x256 extraction (GitHub mirror, see `datasets/fusion/SOURCE.md`): 20 pairs,
  MRI = grayscale, PET = RGB pseudo-colour, matching filenames.

## Result on pair 25015 (M2, 8 GB, torch 2.15)
- MPS: ~1.7 s per 256x256 pair (after warm-up); CPU: ~2.0 s. Both well inside the 60 s timeout (§10.4).
- Outputs: `spike/outputs/{fused_swinfusion,fused_average,grid}.png`.
- Visually: SwinFusion keeps MRI gyri/edges sharp with PET colour on top; averaging is washed out (contrast halved).
  Minor: SwinFusion background is dark grey rather than pure black.

## Flags / risks
- **SwinFusion has no licence file** (README: "based on SwinIR, follow their licenses" - SwinIR is Apache-2.0).
  OK for an academic prototype with citation; not OK to redistribute commercially.
- **Dataset**: AANLIB images are copyrighted by the authors; educational use with citation. Mirror repo has no licence.
- First MPS call is slow (kernel warm-up) - the service should warm up once at startup.

## Re-run
```
python3.11 -m venv fusion-service/.venv && fusion-service/.venv/bin/pip install -r fusion-service/requirements.txt
fusion-service/scripts/download_weights.sh && fusion-service/scripts/download_dataset.sh
fusion-service/.venv/bin/python fusion-service/spike/fuse_one.py datasets/fusion/MRI/25015.png datasets/fusion/PET/25015.png fusion-service/spike/outputs
```
