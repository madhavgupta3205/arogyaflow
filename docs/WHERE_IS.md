# Where is ...?

The exact file and function for each part people ask about. Paths are from the repo root.
Server paths start with `server/src/`. Tests sit next to the file as `*.test.ts`.

## Triage

### Triage keywords
- **File:** `server/src/services/triage/keywords.ts`
- **Tables:** `SYMPTOM_KEYWORDS` (symptom words), `SIGNAL_KEYWORDS` (extra signals such as sweating), `DIRECT_RED_FLAG_KEYWORDS` (words that are a red flag on their own). They cover English, Hinglish and Hindi.
- **Function:** `keywordCheck(freeText)` normalises the text with `normalize()`, then returns `keywordSymptoms`, `signals` and `keywordRedFlags`. It does not handle negation ("no fever" still matches fever). That is a known limitation.
- `warmUpKeywords()` compiles the regexes once at server start (`server/src/index.ts`).

### Triage rules (the band decision)
- **File:** `server/src/services/triage/rules.ts`
- **Table:** `BAND_RULES` (each rule has an id, band, reason and a `when` test). `FALLBACK_RULE` is ROUTINE. `AGE_MODIFIER` raises age ≥ 65 to at least PRIORITY.
- **Function:** `applyRules(facts)`. The first matching rule sets the band. Reasons from all matching rules with that band are kept. The age modifier is applied last.
- Red flags are found in `server/src/services/triage/redFlags.ts` → `detectRedFlags()`. If any red flag is present, `runTriage` sets URGENT and skips `applyRules`.
- **The LLM never picks the band.** It can only add symptoms and red flags. The band comes from these rules.

### LLM call and fallback
- **LLM call:** `server/src/services/triage/llm.ts` → `createOllamaExtractor()`. It POSTs to Ollama `/api/chat` with a JSON schema (`LLM_FORMAT_SCHEMA`), a system prompt (`buildSystemPrompt`) and few-shot examples (`FEW_SHOT_EXAMPLES`).
- `getTriageExtractor()` returns the extractor, or `undefined` when `LLM_MODE=off`.
- **Fallback:** `server/src/services/triage/triageService.ts`:
  - `safeExtract()` races the call against Settings `llmTimeoutMs` (6 s default). A timeout, HTTP error, bad JSON or wrong shape all become `llmStatus: 'FAILED'`. It never throws.
  - `runTriage()` always runs keywords and rules, so triage still works with the LLM SKIPPED or FAILED.
  - The LLM's summary is dropped if it names facts that are not in the merged result (`summaryGuard.ts` → `checkSummary`).
- **Pipeline order** inside `runTriage()`: keywords, LLM, merge, red flags, rules, confidence (`confidence.ts` → `computeConfidence`), summary guard.

### Signed triage preview
- **File:** `server/src/services/triage/previewToken.ts`
  - `signPreview(input, result, now)` returns an HMAC-SHA256 token over the exact input and the full result. The key is derived from `JWT_SECRET`. It is valid for `TRIAGE_PREVIEW_TTL_MS` (15 min).
  - `verifyPreview(token, input, now)` checks the signature (constant time), the expiry, and that the input is unchanged.
- `server/src/services/triage/preview.ts` → `previewTriage()` runs `runTriage` and signs the result. The route is `POST /triage/preview` in `server/src/routes/triage.routes.ts`.
- `server/src/services/triage/verify.ts` → `verifyTriageResult()` is used at registration. It checks the token, so a client cannot change the LLM-derived fields.

## Queues

### Queue score and sort (New lane)
- **File:** `server/src/services/queue/newLane.ts`
- `rankVisit()` computes **score = bandPoints[band] + waitMinutes × agingRate**. A visit is `capped` once its wait is at least `maxWaitMinutes`.
- `compareRanked()` sorts capped visits first (oldest first), then by score (high first), then earlier arrival, then lower token.
- `computeNewLaneOrder()` ranks, sorts and then applies rejoin insertion.
- Scores are computed at request time, never stored. The lanes are loaded straight from the Visit collection: `server/src/services/queue/queries.ts` → `loadNewLane`, `loadReviewLane`.

### callNext and the atomic claim
- **callNext:** `server/src/services/visits/call.ts` → `callNext()`. It loads both lanes, builds the callable reviews and the New order, asks `chooseNext()`, then claims. If the claim loses a race, the loop re-queries and tries again.
- **Atomic claim:** `server/src/services/queue/claim.ts` → `claimWaitingVisit()`. It is a `findOneAndUpdate` with `{ _id, status: 'WAITING' }` in the filter, so only one doctor can win.
- `callSpecific()` in the same `call.ts` lets a doctor call one named patient. It needs a reason of at least 5 characters.

### Review reservation and interleave
- **Reservation set:** `server/src/services/visits/reviews.ts` → `checkInReview()`. When the preferred doctor is rostered and not OFF_DUTY, it sets `reviewReservedUntil = now + reviewReservationMinutes` (30 min default).
- **Reservation checked:** `server/src/services/queue/reviewLane.ts` → `isReviewCallableBy()`. A review is open to any doctor if there is no reservation, if it has ended, or if the preferred doctor is off the roster or OFF_DUTY. `callableReviews()` filters the review lane for one doctor.
- **Review lane order:** `compareReview()` (oldest check-in first) and `computeReviewLaneOrder()` in the same file.
- **Interleave:** `server/src/services/queue/chooseNext.ts` → `chooseNext()`. A review is taken after every `reviewInterleave` (3) new patients, or at once if the New lane is empty. Each doctor's counter is `newSinceReview` on the Roster.
- Expired reservations are cleared by `server/src/services/housekeeping/housekeeping.ts` → `expireReservations()`.

### Missed and rejoin
- **Not here:** `server/src/services/visits/missed.ts` → `markNotHere()` (CALLED → MISSED). A second miss closes the visit as NO_SHOW.
- **Rejoin:** `rejoin()` in the same file (MISSED → WAITING). It must happen within `missedRejoinMinutes` (30), and at most `maxRejoins` (1) times. It sets `rejoinPosition` (2).
- **Expiry:** `expireMissed()` closes MISSED visits after the window. It runs from housekeeping.
- **Where the rejoined patient lands:** `server/src/services/queue/rejoin.ts` → `applyRejoinInsertion()`. The patient goes in after k others, with k = min(natural position, rejoinPosition, lane size).
- `server/src/services/queue/claim.ts` → `decrementRejoinSlots()` moves rejoined patients one slot up after each call.

### Referral
- `server/src/services/visits/consult.ts` → `refer()`. It creates a new WAITING visit in the target department's New lane. That visit keeps the **original `arrivalAt`**, so waiting credit carries over. It gets tag REFERRAL and a new token. Then the original visit is closed as REFERRED. Referring to the same department is refused.

### Wait estimate
- **Pure formula:** `server/src/services/queue/estimateWait.ts` → `estimateWait()`. It computes estimate = ceil(ahead × avgConsultMinutes / activeDoctors) and shows a range of ×0.8 to ×1.3, rounded to 5 minutes. The result is PAUSED when no doctor is active and NEXT when nobody is ahead.
- `averageConsultMinutes()` averages the last 10 consults, clamped to 2–15 minutes. If there are none, it falls back to Settings `defaultConsultMinutes`.
- **Caller with DB data:** `server/src/services/queue/queries.ts` → `getWaitEstimate()`.

## Settings

### Settings defaults
- `server/src/config/settingsDefaults.ts` → `SETTINGS_DEFAULTS` (every PRD §18 number: bandPoints 60/30/0, agingRate 1.0, maxWaitMinutes 90, reviewInterleave 3, timeouts, ...).
- `server/src/models/Settings.ts` → `getSettings()`. Code reads values through this function and never hard-codes them.
- CLI: `server/src/scripts/settings.ts` (`npm run settings -w server -- key=value`).

## Real-time

### Socket events
- `server/src/socket/events.ts`:
  - `EventPayloads` lists the six events: `queue:changed`, `visit:called`, `visit:changed`, `tests:changed`, `fusion:changed`, `roster:changed`.
  - Builder functions: `queueChanged`, `visitCalled`, `visitChanged`, `testsChanged`, `fusionChanged`, `rosterChanged`. Each one decides which rooms get the event.
  - `socketRooms` names the rooms (`dept:X`, `doctor:id`, `visit:publicId`, `diagnostics`, `staff`). `emitEvent()` sends an event.
- `server/src/socket/server.ts` → `attachSocketServer()`, `canJoinRoom()`.
- Client side: `client/src/hooks/use-socket.ts`, `client/src/lib/socket-invalidation.ts`.

## Fusion (details in [FUSION_DEEP_DIVE.md](FUSION_DEEP_DIVE.md))

### The /fuse endpoint
- `fusion-service/app/main.py` → `create_app()`, which defines `@app.post("/fuse")` (the inner function `fuse`). The actual steps are in its inner `work()` function. `GET /health` is in the same place.
- Server caller: `server/src/services/fusion/client.ts` → `httpFusionClient.fuse`. Orchestration: `server/src/services/fusion/service.ts` → `maybeTriggerFusion`, `runFusion`, `claimFusion`, `executeFusion`.

### YCbCr pipeline
- `fusion-service/app/preprocess.py`:
  - `prepare_pair()`: pad to square, resize to 256×256, convert PET from BGR to YCrCb.
  - `PreparedPair.pet_y` is the PET luminance.
  - `recombine()` puts the fused Y back with the PET Cr/Cb.
- OpenCV calls this colour space YCrCb. It is the same thing as YCbCr with the two chroma channels in the other order.

### Background mask
- `fusion-service/app/masking.py`:
  - `background_mask()` is True where MRI ≤ 10 **and** PET Y ≤ 10 (`BACKGROUND_THRESHOLD`).
  - `apply_mask()` and `mask_background()` set fused Y to 0 there.
  - `neutralise_chroma()` sets Cr/Cb to 128 there, so the background is pure black.

### The 4 fusion metrics
All are in `fusion-service/app/metrics.py`. They are computed on 8-bit luminance: the fused Y (after masking) against the MRI and the PET Y. `all_metrics()` combines them.
- **Entropy (EN):** `entropy(fused_y)`. It uses the fused image only, not the sources. Shannon entropy of the 256-bin histogram, in bits (0–8).
- **SSIM:** `ssim(a, b)` uses an 11×11 Gaussian window with σ 1.5. **Combined as the mean: (SSIM(F, MRI) + SSIM(F, PET_Y)) / 2.**
- **Mutual information (MI):** `mutual_information(a, b)` uses a 256×256 joint histogram and log base 2. **Combined as the sum: MI(F, MRI) + MI(F, PET_Y).** So MI can be larger than 1.
- **Qabf:** `qabf(mri, pet_y, fused_y)` is the Xydeas–Petrović edge-preservation metric (Sobel gradients). It already uses both sources inside one formula. Each source's edge preservation is weighted by that source's gradient strength. The result is between 0 and 1.

## Evaluation

### Wilcoxon test
- `eval/fusion_eval/stats.py` → `wilcoxon_p(model, baseline)`. This is a paired, two-sided Wilcoxon signed-rank test (`scipy.stats.wilcoxon`). It returns 1.0 if all differences are zero.
- It is used in `eval/fusion_eval/summarize.py` → `wins_table()` and `criterion()`.

### SimPy simulator
- `eval/queue_sim/sim.py`:
  - `generate_patients()` makes Poisson arrivals, the band mix and lognormal consult times.
  - `simulate(patients, doctors_n, policy)` is the SimPy event loop.
  - `run_metrics()` computes the results.
- The queue rules are ported to Python in `eval/queue_sim/ordering.py`: `new_lane_order`, `callable_reviews`, `choose_next`.
- The runner is `eval/queue_sim/run_sim.py` → `main()`.

### Golden-case check
- `eval/queue_sim/make_golden.ts` runs the **real** server functions on random fixtures and writes `eval/queue_sim/golden.ndjson`. The functions are `computeNewLaneOrder`, `computeReviewLaneOrder`, `callableReviews` and `chooseNext`.
- `eval/queue_sim/tests/test_golden.py` checks that `ordering.py` gives identical answers. The tests are `test_new_lane_order`, `test_review_lane`, `test_choose_next` and `test_call_sequence`.
- `npm run test:eval` regenerates the golden file first, so it always matches the current server code.
