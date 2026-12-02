# Fusion deep dive

This page is for teammates who will explain and defend the MRI+PET fusion part. It follows one request from upload to the image on the doctor's screen. Then it covers how we evaluated it. Line numbers are correct as of this commit.

## 0. The one-paragraph version

When a technician uploads both an MRI and a PET image for a visit, the server sends the pair to a small Python service. The service resizes both images to 256×256. It splits the PET into brightness (Y) and colour (Cr, Cb). It fuses the MRI with the PET brightness, using **SwinFusion with the authors' own pretrained MRI-PET weights**. It sets the shared background to black, puts the PET colour back, and returns a PNG plus four quality numbers. We then compared SwinFusion with two simple baselines on 20 public image pairs.

## 1. What we did and did not build

- **We did not train or fine-tune any model.** SwinFusion is by Ma, Tang et al. ("SwinFusion", IEEE/CAA Journal of Automatica Sinica 9(7), 2022).
- The **network code** is copied unchanged from the authors' GitHub repo, at a pinned commit: `fusion-service/vendor/swinfusion/network_swinfusion1.py`.
- The **weights** are the **authors' pretrained MRI-PET checkpoint** (`Model/Medical_Fusion-PET-MRI/.../10000_E.pth`, 55 MB). `fusion-service/download_weights.sh` downloads it to `fusion-service/weights/swinfusion_pet_mri.pth` (gitignored). It loads with `strict=True`, so the network matches the checkpoint exactly.
- **What we built:**
  - the service around the model: input checks, preprocessing, colour handling, background mask and metrics
  - the server integration: trigger, atomic claim, timeout and failure handling
  - the viewer
  - the evaluation
- Why SwinFusion was chosen is in `fusion-service/SPIKE_NOTES.md` and `PRD.md` §10.2. It runs on the Mac GPU (MPS), loads cleanly, and is a hybrid CNN + Swin Transformer that was published with medical weights.
- Licence note (from `SPIKE_NOTES.md`): the upstream repo has no licence file. It is based on SwinIR (Apache-2.0). We use it for an academic prototype, with citation.

## 2. End-to-end flow

```
Technician uploads MRI or PET result
  → server: completeTestOrder()                   server/src/services/tests/results.ts:54
  → maybeTriggerFusion()  (fire and forget)       server/src/services/fusion/service.ts:231
  → runFusion(): pickFusionPair + claimFusion     service.ts:216, pair.ts:44, service.ts:82
  → executeFusion(): POST /fuse with timeout      service.ts:104, client.ts:69
      → fusion-service /fuse                      fusion-service/app/main.py:136
  → write uploads/{visitId}/fusion.png, set READY (or FAILED)
  → emit fusion:changed (Socket.IO)               server/src/socket/events.ts:129
  → doctor's fusion viewer refetches              client/src/pages/doctor/fusion-viewer.tsx
```

### 2.1 Server side (Node)

1. **Trigger.** `completeTestOrder()` (`server/src/services/tests/results.ts:54`) calls `maybeTriggerFusion()` (`server/src/services/fusion/service.ts:231`). It only acts for test keys `MRI` and `PET` (`pair.ts` → `isFusionTest`). It is fire-and-forget, so the upload response never waits for fusion.
2. **Pick the pair.** `pickFusionPair()` (`server/src/services/fusion/pair.ts:44`) takes the newest COMPLETED MRI order and the newest COMPLETED PET order that have a PNG/JPEG file. If either is missing, nothing happens, and the status stays NOT_APPLICABLE.
3. **Atomic claim.** `claimFusion()` (`service.ts:82`) runs a `findOneAndUpdate` that moves `fusionStatus` to PENDING only from an allowed status. So two uploads finishing together cannot fuse twice.
4. **Call the service.** `executeFusion()` (`service.ts:104`):
   - It reads both files and calls `httpFusionClient.fuse` (`server/src/services/fusion/client.ts:69`). That function sends a multipart POST to `{fusionServiceUrl}/fuse`.
   - The request is cut off after Settings `fusionTimeoutMs` (60 s default).
   - It checks that the reply is really a PNG.
   - It writes `uploads/{visitId}/fusion.png` atomically (temp file, then rename).
   - It stores READY with the metrics, the model name, the time taken and the exact source files.
5. **Any failure → FAILED.** This covers the service being down, a timeout, or a bad reply. The rest of the app keeps working. The doctor sees the original images and a "Try fusion again" button, which calls `POST /fusion/:visitId/run` in `server/src/routes/fusion.routes.ts:28`.
6. **Newer upload while running.** `executeUntilCurrent()` (`service.ts`, just before `runFusion`) re-checks the pair after a run. It fuses again if a newer MRI or PET arrived meanwhile.
7. **Restart safety.** On server start, `failStalePendingFusion()` (`service.ts:255`) turns any PENDING visits left from a crash into FAILED.
8. **Every status change** emits `fusion:changed`.
9. **Method switch:** `FUSION_METHOD=model|average` (`server/src/config/env.ts`). The e2e tests use `average`, so they do not need the model.

### 2.2 Fusion service (Python, FastAPI)

The service starts with `fusion-service/run.sh` (uvicorn on port 8001). Everything below is in `fusion-service/app/`.

**Step 1: Start-up, model loaded once.** `create_app()` (`main.py:101`) has a `lifespan` that builds `SwinFusionFuser` once (`fusers.py:35`). The constructor (`fusers.py:40`):
- picks the device with `pick_device()` (`fusers.py:25`): Apple MPS if available, else CPU
- builds the network with the upstream PET-MRI hyper-parameters (`fusers.py:54-58`): `in_chans=1`, `embed_dim=60`, `depths=[6,6,6,6]`, `num_heads=[6,6,6,6]`, `window_size=8`
- loads the weights with `torch.load(..., weights_only=True)` and `load_state_dict(strict=True)`
- runs `warm_up()` (`fusers.py:83`) on a blank image, because the first MPS call is slow while kernels compile

With `FUSION_MODEL=off`, no model is loaded and only `method=average` works.

**Step 2: Request checks.** `@app.post("/fuse")` (`main.py:136`):
- refuses bodies over about 20 MB, both from the declared length and while streaming (`_limited`, `main.py:45`)
- `_read_form()` (`main.py:65`) needs the parts `mri` and `pet` and a `method` (`model` or `average`, default `model`). It checks each part against 10 MB before reading it.

**Step 3: Decode.** `decode_image()` (`preprocess.py:107`):
- accepts PNG or JPEG only (`sniff`, by magic bytes)
- reads the width and height from the file header before decoding (`image_size`). It refuses anything over 4096×4096, which stops "decompression bombs".
- decodes the MRI as greyscale and the PET as colour (BGR)

Errors come back as 400 with a clear message.

**Step 4: Preprocess.** `prepare_pair()` (`preprocess.py:156`):
- `pad_to_square()` (`preprocess.py:140`) centres the image on a black square. The image is never stretched.
- `to_model_size()` (`preprocess.py:152`) resizes to **256×256** (`cv2.INTER_AREA`).
- The PET is converted **BGR → YCrCb** (`cv2.COLOR_BGR2YCrCb`). Y is brightness, and Cr/Cb are colour. `PreparedPair.pet_y` (`preprocess.py:136`) is the Y channel.

**Step 5: Why YCrCb?** The PET is a pseudo-colour image. Its colour map carries the PET signal, and its brightness carries structure. The model takes two single-channel images, so we fuse the **MRI with the PET's Y only**. Then we put the PET's own colour back. This is the standard approach for MRI-PET fusion and the one SwinFusion's PET-MRI weights were trained for (one input channel each). OpenCV's "YCrCb" is YCbCr with the two chroma channels swapped.

**Step 6: Fuse.** In `work()` (`main.py:159`):
- `method=model` → `SwinFusionFuser.fuse()` (`fusers.py:88`):
  - scales both images to [0, 1] tensors (`_to_tensor`)
  - mirror-pads them to a multiple of the window size, 8 (`_pad`, the same trick upstream uses)
  - runs the network under `no_grad`, crops back to 256×256, clamps to [0, 1], and returns 8-bit Y
  - a lock allows one inference at a time, because the 8 GB Mac is shared with Ollama
- `method=average` → `average_fuse()` (`fusers.py:20`): the pixel mean (MRI + PET_Y) / 2. This is the baseline.

**Step 7: Background mask.** SwinFusion leaves the area outside the head dark grey instead of black. `main.py:167-169` handles this:
- `background_mask()` (`masking.py:22`) is True where **MRI ≤ 10 and PET_Y ≤ 10** (`BACKGROUND_THRESHOLD = 10`). Both scans must be near black.
- `apply_mask()` (`masking.py:33`) sets fused Y to 0 there.
- `neutralise_chroma()` (`masking.py:52`) sets PET Cr/Cb to 128 (no colour) there, so those pixels become pure black instead of the colour map's dark blue.
- The mask is applied **the same way for every method**. It only changes the fused image, never the sources.

**Step 8: Recombine and encode.** `recombine()` (`preprocess.py:162`) puts the masked fused Y into the PET's YCrCb image and converts back to BGR. `encode_png()` (`preprocess.py:169`) encodes it.

**Step 9: Metrics.** `all_metrics(pair.mri, pair.pet_y, fused_y)` (`metrics.py:101`, called at `main.py:172`) runs on the **masked fused Y**, so the numbers describe the image the doctor sees. See section 3.

**Step 10: Reply.** The JSON reply is `{ fusedImageBase64, metrics, method, model, ms }`. Here `ms` covers preprocessing, fusion, mask, recombine and PNG encoding. Decoding is not included. The heavy work runs in a thread pool (`run_in_threadpool`), so the server stays responsive.

## 3. The four metrics, exactly

All four are in `fusion-service/app/metrics.py`. They are computed on 8-bit, single-channel images: fused Y (F), MRI (A) and PET Y (B). They are reference-free, because there is no "true" fused image to compare against. Higher is better for all four.

| Metric | Function | How the two sources combine | Range |
|---|---|---|---|
| Entropy (EN) | `entropy(F)` (`metrics.py:29`) | **It doesn't.** It looks at the fused image only: Shannon entropy of the 256-bin grey-level histogram. | 0–8 bits |
| SSIM | `ssim(a, b)` (`metrics.py:36`) | **Mean:** (SSIM(F, MRI) + SSIM(F, PET_Y)) / 2 (`metrics.py:104`) | about 0–1 |
| Mutual information (MI) | `mutual_information(a, b)` (`metrics.py:54`) | **Sum:** MI(F, MRI) + MI(F, PET_Y) (`metrics.py:105`). This is the usual fusion convention, so it is not bounded to 0–1. | bits |
| Qabf | `qabf(A, B, F)` (`metrics.py:89`) | **Built in:** a weighted average over both sources. Each pixel's edge preservation from A and from B is weighted by A's and B's own gradient strength. | 0–1 (perfect copy ≈ 0.975) |

Details:
- **SSIM** follows Wang et al. 2004: an 11×11 Gaussian window with σ = 1.5, C1 = (0.01·255)², C2 = (0.03·255)², averaged over the image.
- **MI** uses a 256×256 joint histogram and log base 2.
- **Qabf** follows Xydeas & Petrović 2000. It uses Sobel gradients for edge strength and direction. A sigmoid with the standard constants (`metrics.py:63-66`) turns "how much of the strength and direction survived" into a 0–1 score. `_edge_preservation` is at `metrics.py:78`.
- Tests with known answers are in `fusion-service/tests/test_metrics.py`. For example: SSIM of an image with itself is 1, MI of an image with itself equals its entropy, and a uniform 256-level image has 8 bits of entropy.

## 4. The evaluation (`eval/fusion_eval/`)

Run with `npm run eval:fusion`. It has two steps, because the model needs the fusion venv and the stats need the eval venv.

### Step 1: `eval/fusion_eval/fusion_eval.py` (runs in `fusion-service/.venv`)
- **Same code as the live service.** It imports `fusion-service/app` directly: `decode_image`, `prepare_pair`, the fusers, `recombine` and `all_metrics`. So the numbers describe the real service.
- **Data:** all 20 pre-aligned 256×256 AANLIB (Harvard Whole Brain Atlas) MRI–PET pairs in `datasets/fusion/`. These come from `fusion-service/scripts/download_dataset.sh`.
- **Methods:**
  - `swinfusion`: the pretrained model
  - `average`: the service baseline
  - `max`: `max_fuse()`, which takes the brighter pixel. It is defined in the eval only (`fusion_eval.py:51`).
- `run_method()` (`fusion_eval.py:57`) times the same window as the service's `ms`.
- **Variants:** each method is scored **raw** (no mask) and **masked** at thresholds 0, 10 and 20 (`SENSITIVITY_THRESHOLDS`, `masking.py`). "Masked, 10" is what the live service does.
- **Output:** `results/per_pair.csv` (one row per pair, method and variant), `results/run_info.json` (machine, device, versions) and the example images.

### Step 2: `eval/fusion_eval/summarize.py` (runs in `eval/.venv`)
It uses the pure functions in `eval/fusion_eval/stats.py`:
- `mean_std()` (`stats.py:17`): mean and **sample** standard deviation (ddof = 1)
- `win_counts()` (`stats.py:33`): on how many of the 20 pairs SwinFusion is higher, equal or lower
- `wilcoxon_p()` (`stats.py:44`): a **paired, two-sided Wilcoxon signed-rank test** (`scipy.stats.wilcoxon`; exact for n ≤ 50 without ties). It is paired because every method runs on the same 20 pairs. It is non-parametric because 20 differences are too few to assume a normal distribution.
- `better_by_mean()` (`stats.py:53`) and `criterion_met()` (`stats.py:58`): the PRD §2.3 test, "model better on at least 3 of 4 metrics" (`CRITERION_NEED = 3`)
- `summarize.py` also checks a stricter reading, "better **and** p < 0.05" (`ALPHA`, `summarize.py:30`, `criterion()` at line 91).
- **Output:** `results/summary.csv`, `results/tables.md` (generated) and `results/grid.png` (4 example pairs × MRI / PET / averaging / max / SwinFusion).
- `eval/fusion_eval/REPORT.md` is the hand-written write-up of these tables.

### Results (from `eval/fusion_eval/REPORT.md`, 20 pairs, M2 Mac, MPS)

| Scoring | EN | SSIM | MI | Qabf | §2.3 (≥ 3 of 4) |
|---|---|---|---|---|---|
| Raw, vs averaging | win 20/20 | lose 0/20 | lose 0/20 | win 20/20 | **not met** (2/4) |
| Masked (≤ 10), vs averaging | win 20/20 | win 20/20 | lose 0/20 | win 20/20 | **met** (3/4) |
| Masked (≤ 10), vs max selection | win 20/20 | win 19/20 | lose 0/20 | win 20/20 | **met** (3/4) |

- Qabf, masked: SwinFusion 0.777 vs averaging 0.445 vs max 0.753.
- The result holds at thresholds 0, 10 and 20.
- **Speed:** about 1.70 s per pair on MPS, against about 1 ms for the baselines. Loading the model plus warm-up takes about 5 s once at start-up.

## 5. Questions the panel may ask

**Did you train the model?**
No. We use the SwinFusion authors' published network and their pretrained MRI-PET weights, unchanged. Our work is the service, the integration and the evaluation.

**Why fuse only the PET's Y channel?**
The model takes two single-channel inputs. PET's colour is a display colour map, so we keep it as is and fuse only its brightness with the MRI. Then we restore the colour (`preprocess.py:162`).

**Why is the background mask fair?**
- It only touches pixels where **both** scans are near black (≤ 10 of 255), so it cannot change anything inside the anatomy.
- It is applied identically to every method, and the sources are never masked.
- The result holds at thresholds 0, 10 and 20.
- We report **both** raw and masked scores. We are open that the mask was added after the raw scores showed SwinFusion's grey background (`REPORT.md`, "Honest caveat").

**Why does SwinFusion lose on MI, and lose on SSIM before masking?**
- Averaging and max selection are simple functions of the inputs, so by design they stay close to them. That is exactly what SSIM and MI reward. Max selection copies one source at every pixel, so it gets the highest MI.
- A learned model remaps intensities to bring out detail. That lowers SSIM and MI against the raw sources.
- Before masking, SwinFusion's grey background also pulled SSIM down, over 40–65% of the image. The mask removed that. MI stays lower because of what happens inside the brain, not the background.

**Do these metrics prove clinical value?**
No. All four are reference-free image statistics. There is no ground truth and no clinician rating. "Better" means better on these four numbers only.

**Why Wilcoxon and not a t-test?**
The data is paired (the same 20 pairs for each method). With only 20 differences, we do not assume they are normally distributed. Note that we ran 16 tests per variant with no multiple-comparison correction. Most p-values are 1.9 × 10⁻⁶, which is the smallest possible value when all 20 pairs go one way.

**What if the fusion service is down or slow?**
The server marks the visit FAILED after an error or after `fusionTimeoutMs` (60 s). The doctor sees the original MRI and PET and can press "Try fusion again". Nothing else waits on fusion (`server/src/services/fusion/service.ts`).

**Limits?**
- 20 pairs from one atlas, already registered, so there is no registration error to deal with.
- One model with one set of weights and no fine-tuning.
- Timing comes from one 8 GB M2.
- The full list is in `eval/fusion_eval/REPORT.md` → "Limits".

## 6. Tests that cover fusion
- `fusion-service/tests/test_api.py`: `/health`, `/fuse` with both methods, error codes, size limits, decompression bomb, padding instead of stretching.
- `fusion-service/tests/test_preprocess.py`: shapes, Y channel, recombine round-trip, aspect ratio kept.
- `fusion-service/tests/test_masking.py`: the threshold is 10, the background becomes exact black, the inputs are not changed, every method is masked.
- `fusion-service/tests/test_metrics.py`: known-answer checks for all four metrics.
- `eval/fusion_eval/tests/test_stats.py`, `test_masking.py`: the statistics helpers and the evaluation's use of the mask.
- Server: `server/src/services/fusion/*.test.ts`, `server/src/routes/fusion.test.ts`. E2E: `client/e2e/fusion*.spec.ts`.

Run with `npm run test:fusion` and `npm run test:eval`.
