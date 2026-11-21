# Fusion evaluation (Prompt 11, PRD §10.7, §25.4)

2026-11-21 · Apple M2, 8 GB · SwinFusion (PET-MRI weights) on MPS · 20 AANLIB MRI–PET pairs · `npm run eval:fusion`

**These results replace every fusion figure from earlier reports (§10.7).** Prompt 10's single-pair numbers
(pair 25015) are reproduced exactly by this run (EN 4.62, SSIM 0.249, MI 2.91, Qabf 0.842), so the script
measures what the live service produces.

Generated tables: [`results/tables.md`](results/tables.md). Per pair: [`results/per_pair.csv`](results/per_pair.csv).
Means: [`results/summary.csv`](results/summary.csv). Image grid: [`results/grid.png`](results/grid.png).

## Headline
- **Raw (what the service reports today): §2.3 is not met.** SwinFusion beats averaging on 2 of 4 metrics
  (EN and Qabf, 20/20 pairs each) and loses on the other 2 (SSIM and MI, 0/20 pairs each).
- **With the background mask: §2.3 is met.** SwinFusion beats averaging on 3 of 4 metrics (EN, SSIM and Qabf,
  each 20/20 pairs, Wilcoxon p < 0.001) and still loses on MI (0/20). The same holds against max selection.
  The result doesn't depend on the exact threshold: it holds at ≤ 0 (pure black only), ≤ 10 and ≤ 20.
- **Edges are where the model is clearly better:** Qabf 0.78 vs 0.44 for averaging. Against max selection
  the gap is small (0.781 vs 0.758), though SwinFusion is ahead on all 20 pairs.
- **Speed:** 1.70 s per pair on MPS (± 0.02 s), against about 1 ms for either baseline. Loading the model
  and warming it up takes 5.1 s once at start-up.

## Method
- **Data:** all 20 pre-aligned 256×256 AANLIB MRI–PET pairs in `datasets/fusion` (see `SOURCE.md` there).
- **Same code as the service:** `fusion_eval.py` imports `fusion-service/app`:
  - `decode_image` and the §10.3 `prepare_pair` (pad to square, 256×256, MRI grey, PET → YCrCb)
  - the fuser, then `recombine` and `metrics.all_metrics`

  Nothing in the service was changed.
- **Methods:**
  - **SwinFusion:** `SwinFusionFuser`, loaded once with its warm-up, as at service start.
  - **Averaging:** `average_fuse`, the service's baseline.
  - **Max selection:** `max(MRI, PET Y)` per pixel. It is defined in the eval only, because the service has
    no max method.
- **Metrics:** §10.5, computed on 8-bit luminance (the fused Y against the MRI and the PET Y channel, the
  two images that were actually fused). The values are rounded to 4 decimals by the service code.
- **Background mask:**
  - Wherever both the MRI and the PET Y are ≤ **10** (of 255), the fused pixel is set to 0, for every method
    alike.
  - The sources are never masked.
  - On average 43% of each image is background by this rule (40% at ≤ 0, 45% at ≤ 20).
  - Averaging and max selection are already near 0 there, so the mask mostly removes SwinFusion's dark-grey
    background.
- **Statistics:**
  - Mean ± sample std over the 20 pairs.
  - Per metric: wins / ties / losses of SwinFusion against each baseline, and a paired two-sided Wilcoxon
    signed-rank test (exact, scipy). This makes 16 tests per variant, with no multiple-comparison
    correction. With 20 of 20 pairs going one way, p = 1.9 × 10⁻⁶ is the smallest p this test can give.
- **"Better" for §2.3:** a higher mean over the 20 pairs. The stricter reading (higher mean and p < 0.05)
  gives the same answer in every row.
- **Time:** measured per pair the same way as the service's `ms`: preprocessing, fusion, recombination
  and PNG encoding. MPS is synchronised, and decoding is not included. Ollama was idle during the run
  (no model loaded), with a 1-minute load average of 3.7 → 2.7.

## Results

### Raw (as the service scores today)
| Method | EN | SSIM | MI | Qabf |
|---|---|---|---|---|
| SwinFusion | **6.18 ± 0.59** | 0.362 ± 0.043 | 3.46 ± 0.25 | **0.781 ± 0.032** |
| Averaging | 5.22 ± 0.61 | 0.664 ± 0.043 | 4.36 ± 0.35 | 0.441 ± 0.014 |
| Max selection | 4.82 ± 0.54 | **0.699 ± 0.039** | **5.28 ± 0.55** | 0.758 ± 0.035 |

### Background mask (≤ 10)
| Method | EN | SSIM | MI | Qabf |
|---|---|---|---|---|
| SwinFusion | **5.26 ± 0.67** | **0.706 ± 0.037** | 3.43 ± 0.27 | **0.777 ± 0.031** |
| Averaging | 4.99 ± 0.62 | 0.662 ± 0.043 | 4.15 ± 0.37 | 0.445 ± 0.014 |
| Max selection | 4.56 ± 0.55 | 0.699 ± 0.039 | **5.03 ± 0.55** | 0.753 ± 0.034 |

### SwinFusion wins out of 20 pairs (Wilcoxon p)
| vs | Scoring | EN | SSIM | MI | Qabf | §2.3 (≥ 3 of 4) |
|---|---|---|---|---|---|---|
| Averaging | raw | 20 (1.9e-6) | 0 (1.9e-6) | 0 (1.9e-6) | 20 (1.9e-6) | **not met** (2/4) |
| Averaging | masked | 20 (1.9e-6) | 20 (8.8e-5) | 0 (1.9e-6) | 20 (1.9e-6) | **met** (3/4) |
| Max selection | raw | 20 (1.9e-6) | 0 (1.9e-6) | 0 (1.9e-6) | 20 (1.9e-6) | **not met** (2/4) |
| Max selection | masked | 20 (1.9e-6) | 19 (1.0e-4) | 0 (1.9e-6) | 20 (1.9e-6) | **met** (3/4) |

No ties anywhere. Losses = 20 − wins.

### Inference time per pair (M2, MPS)
| Method | Mean ± std | Median | Range |
|---|---|---|---|
| SwinFusion | 1698 ± 20 ms | 1690 ms | 1672–1734 ms |
| Averaging | 1.3 ± 0.1 ms | 1.4 ms | 1.1–1.5 ms |
| Max selection | 1.2 ± 0.1 ms | 1.3 ms | 0.9–1.4 ms |

## The metrics in plain words
- **Entropy (EN, bits, 0–8):** how many different grey levels the fused image uses and how evenly. More
  levels usually means more visible detail. It looks only at the fused image, so noise raises it too.
  SwinFusion's raw lead (6.18) is partly its textured grey background: masked, it drops to 5.26, still the
  highest.
- **SSIM (0–1):** how much the local patterns of brightness, contrast and structure in the fused image
  look like the MRI, and like the PET (the mean of the two). 1 means identical.
- **Mutual information (MI, bits, MI with MRI + MI with PET):** how well you could predict the source's grey
  level from the fused image's grey level, pixel by pixel. It is high when the fused image is a simple,
  consistent re-labelling of each source.
- **Qabf (0–1):** how well the edges of both sources (their strength and direction) survive in the fused
  image, weighted towards the strong edges. About 0.975 is the ceiling for a perfect copy.

## Why SSIM and MI favour the simple baselines by construction
- **Averaging** is a fixed linear mix, F = (MRI + PET)/2. Every local pattern in F is a scaled copy of the
  sources' patterns, so its structure correlates strongly with both, which is what SSIM rewards. F is also
  an exact function of each pixel pair, so its grey levels predict the sources' grey levels well, which is
  what MI rewards.
- **Max selection** copies one source's exact value at every pixel. That gives the highest MI of all (5.28
  bits), because the fused image *is* one of the sources almost everywhere.
- **A learned model** remaps intensities non-linearly to bring out detail. That is what a viewer wants, and
  it is also exactly what lowers SSIM and MI against the raw sources.
- **In the raw scores, SwinFusion also loses SSIM in the background.** SSIM compares its grey background
  (mean ≈ 15 of 255 on pair 25015, with texture) with the sources' black on 40–65% of the image. The mask removes this
  part, and SSIM goes from 0.36 to 0.71.
- **MI stays lower with the mask** (3.43 vs 4.15). That gap comes from inside the brain, not from the
  background: the model's intensity mapping isn't a simple function of either source.
- **The fair summary:** none of the four metrics measures diagnostic usefulness. EN and Qabf reward added
  detail and kept edges, and SwinFusion wins both on every pair. SSIM and MI reward staying close to the
  inputs, and the baselines are built to do exactly that.

## PRD §2.3 check
- **Raw: not met** against either baseline (2 of 4: EN and Qabf).
- **Masked (≤ 10): met** against both baselines (3 of 4: EN, SSIM and Qabf). This holds for all 20 pairs on
  each of those metrics, and at thresholds 0, 10 and 20.
- **Honest caveat:** the mask was chosen after the raw scores showed SwinFusion's background offset
  (Prompt 10, pair 25015). It is applied identically to every method and only touches pixels that are near
  black in *both* sources, so it can't reward anything inside the anatomy. Still, the §2.3 claim should
  say "with background masking", and both scorings should be shown to the panel.

## Recommendation: add the mask to the live service (separate prompt)
**Yes, I recommend it, as a post-processing step on the fused Y before recombination.**
- **The image would be cleaner.** The background would be black like the sources, instead of grey with
  faint texture (`grid.png`, last column). This also closes the PROGRESS "dark grey background" known
  issue.
- **The metrics would match what the doctor sees.** They would be computed on the masked image, which is
  the image shown.
- **It is cheap:** two comparisons per pixel, well under 1 ms.

Two cautions:
- **Use the threshold as a fixed constant.** Use 10, like the 10 MB and 4096 px limits; the Python service
  can't read Settings. Dim tissue at or below 10 in *both* scans would be blacked out, but it is invisible
  at that level anyway.
- **Say it in the UI.** Note "background masked" in Technical details, so the panel numbers and the viewer
  numbers can be traced back to each other.

This prompt does not change the service.

## Limits
- **20 pairs** from one atlas (3 scan series). The images are already
  registered and 256×256, so there is no registration error and no real hospital data.
- **Reference-free metrics only.** There is no ground-truth fused image and no clinician rating. "Better"
  here means better on these four numbers, not more useful for diagnosis.
- **One model and one set of weights** (the SwinFusion authors' PET-MRI checkpoint, no fine-tuning).
- **Timing** is one run per pair on one 8 GB M2 with other apps open. Expect ±10% between runs.
