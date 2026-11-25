# Progress

**Status: v0.1 complete (2026-11-26).** All acceptance criteria AC1–AC34 (v0.1 scope) pass. Open: the doctor-labelled triage targets (§2.3, §25.2), the 30-minute demo run (§25.5) and the rehearsal checks under *Not fixed*.

## Done
- **Prompt 0 — scaffold (2026-11-15):** npm-workspaces monorepo per PRD §23.2. `server/` (Express 5 + Socket.IO + TS, Vitest), `client/` (Vite 8 + React 19 + TS, Tailwind v4, shadcn/ui Button, IBM Plex fonts, arogya-ui tokens in `client/src/index.css`). Root `npm run dev` runs both; Vite proxies `/api` and `/socket.io` to :4000. Empty `fusion-service/`, `eval/{queue_sim,triage_eval,fusion_eval}`, `datasets/`, `uploads/` (last two gitignored). Only endpoint: `GET /api/health`.

- **Fusion spike (2026-11-15, PRD §10):** SwinFusion PET-MRI weights run on Mac MPS (~1.7 s/pair, CPU ~2.0 s); 20 Harvard MRI-PET pairs in `datasets/fusion/`; one pair fused with model + averaging baseline (`fusion-service/spike/outputs/`). Details: `fusion-service/SPIKE_NOTES.md`.

- **Prompt 1 — data, seed, auth, settings (2026-11-16):** All §16 models + CaseSummary and the 2 extra AuditLog actions (§8A.12) in `server/src/models/`. Settings doc (`_id: 'global'`) with §18 + §8A.12 defaults via `getSettings()`. `npm run seed -w server` drops the DB and seeds 3 depts, 13 rooms, 6 doctors, 9 users (demo1234), today's roster, 15 returning + 3 story patients (41 visits, 12 test orders). JWT login + `/auth/me` (§17.1), §4.2 matrix in `auth/permissions.ts` with `requirePermission()` middleware. `ensureTodayRoster()` also runs on server start (§5.4). 90 Vitest tests (in-memory Mongo).

- **Prompt 2 — visit state machine + queue engine (2026-11-16):** `services/visits` has the §6.3 table (`stateMachine.ts`; T16 split per E24) and one function per transition (T1–T16). Each one checks the from-state, updates with a conditional `findOneAndUpdate`, and writes the audit entry and §15 events. `services/queue` holds the pure functions (`computeNewLaneOrder`, rejoin insertion, `callableReviews`, `chooseNext`, `estimateWait`), the Visit queries (no stored lists) and the atomic `claimWaitingVisit`. *Call next* locks the doctor (roster AVAILABLE→BUSY) before claiming, and retries if another doctor wins the claim. `socket/events.ts` has the typed §15 events behind a swappable sink (no-op until Prompt 4). 184 tests (94 new), covering §7 rules and §21 E3–E9, E13–E20, E24.

- **Prompt 3 — triage, no LLM (2026-11-16):** `services/triage` runs the §8.4 pipeline: `keywordCheck` (en/Hinglish/Devanagari), merge, §8.5 red flags (`redFlags.ts`, rules as data), §8.6 band rules (`rules.ts`, as data, plus the age modifier), and §8.8 confidence. The LLM step is an injectable `LlmExtractor`; the default stub returns SKIPPED, and any throw becomes FAILED without blocking. It can add symptoms and red flags but never sets the band. Also `chips.ts` (§8.3, 30 keys with Hindi labels) and the zod `triageInputSchema` (§8.2) for Prompt 4. Seeded visits now go through `runTriage`. 368 tests (184 new): every red flag from chips and from text in all three scripts, every rule row with its band and reason, confidence, the pipeline, the schema and the seed.

- **Day 1 review fixes (2026-11-16):** (1) T12 clears `consultStartAt`/`consultEndAt`, T4 clears `consultEndAt`; `recentConsultDurations` skips IN_CONSULT and end-before-start rows. (2) `closeDay(date)` only touches WAITING/CALLED that arrived before that day's close and MISSED missed before it, and frees doctors on that date's roster. (3) `registerVisit` returns 400 for red flags without `redFlagOverrideReason` or a band change without `changeReason`; it writes RED_FLAG_OVERRIDDEN and BAND_CHANGED with their reasons. (4) The LLM step races Settings `llmTimeoutMs`, and OK data is checked against the §8.7 zod schema (`llmExtractionSchema`); a timeout or invalid data gives FAILED. (5) `refer` creates the referral first and `orderTests` inserts the orders first; if the transition then loses, both are deleted. (6) `races.test.ts` has deterministic E4 tests and the conflict-path tests. 393 tests.

- **Prompt 4 — REST API, Socket.IO, housekeeping (2026-11-17):** All in-scope §17 routes in `server/src/routes/` (zod bodies and queries, §4.2 checks). Registration goes through `services/registration` (triage check, find/create patient, E1, then `registerVisit`). Also new: `changeBand`, `buildQueueView`/`annotateLane`, roster PATCH, diagnostics (multer, §9.5 checks by magic bytes, `uploads/{visitId}/{orderId}/`, authenticated file route), the public card + TV board, and `/audit`. `socket/server.ts` binds the event sink to Socket.IO; clients `join` rooms, gated by `canJoinRoom`. `services/housekeeping` runs every 60 s and once at startup: today's roster, E29 catch-up, T16 after close, T7, T13, reservation expiry. All three scopes (ownStatus, ownDept, ownLink) are enforced. `lib/clock.ts` gives routes a clock that tests can pin. 466 tests (73 new), including the required Supertest flows and a socket test with real clients.

- **Prompt 5a — design system, client only (2026-11-17):** arogya-ui tokens in `client/src/index.css` (brand `#0F766E`; band, lane, feedback, red-flag, 8 status tones and TV colours; px type scale; 4 px spacing; radius capped at 8 px; one overlay shadow; 150 ms motion plus the CALLED pulse). Fonts are bundled from @fontsource (Plex Sans, Devanagari, Mono 400/600), so they work offline. Restyled primitives in `components/ui/` (button, input/textarea, label, field, select, checkbox, table with skeleton/empty/error rows, dialog, toast, skeleton). Domain components: `BandChip`, `LaneChip`, `StatusChip` (visit, test, doctor), `AiTag` (`components/chips.tsx`), `RedFlagBanner`. Shells: `AppShell` (220 px nav, 52 px top bar) + `SplitPane`, and `PublicShell` (mobile with a language toggle; TV on a 1920×1080 stage scaled to fit). Dev-only routes `/dev/styleguide`, `/dev/styleguide/public` and `/dev/styleguide/tv` (left out of production builds). `npm run shots -w client -- <routes>` (Playwright) saves full-page PNGs at 1366×768, 390×844 and 1920×1080 to `client/.shots/` (gitignored) and flags page overflow and console errors. Client Vitest: 30 tests (format helpers; enums match the server; every status has a label, a tone and its tokens). Root `npm test` now runs server and client.

- **Prompt 4 review fixes (2026-11-18):** (1) Uploads and cancels on a visit that is not TESTS_PENDING → 409 `VISIT_NOT_OPEN`; T13 (housekeeping and the E15 check-in path) cancels the visit's still-ORDERED tests with "Review expired" and emits `tests:changed`. (2) E1 ignores a MISSED visit past `missedRejoinMinutes`, so E14 re-registration works before housekeeping runs T7. (3) The server checks the client's triageResult against a rules-only run: no rules symptom may be dropped, and with `llmStatus` SKIPPED/FAILED the confidence must match. Reasons are always rebuilt on the server, and NURSE_CHECK uses the checked confidence. (4) T16 `visit:changed` also goes to the `doctor:{id}` room of the doctor who called the patient. (5) `errorHandler`: 413 `PAYLOAD_TOO_LARGE`, and any other 4xx error in the §17 shape (code from the HTTP status text; the message only when `expose`). (6) E1 also blocks while the patient has a same-dept REVIEW-lane visit that is WAITING/CALLED/IN_CONSULT, whatever its `date`. (7) The public card has `almostTurn` (WAITING and `ahead ≤ almostTurnThreshold`). 481 server tests (15 new) + 30 client.

- **Review fix follow-ups (2026-11-18):** (1) With `llmStatus` SKIPPED or FAILED, the triageResult must equal the rules-only run exactly (symptoms, red flags, suggestedBand, confidence), else 400 TRIAGE_MISMATCH; staff raise a band only through `finalBand` + `changeReason`. (2) E1 also blocks on a same-dept REVIEW-lane visit that is MISSED inside its rejoin window, whatever its `date`. (3) Whole repo run through Prettier in a separate commit. 484 server tests + 30 client.

- **Prompt 5b — Login + Staff Desk (2026-11-18):** API client (`client/src/api/`, Bearer JWT, §17 errors, 401 → login). `useLiveUpdates` joins `staff` + `dept:M/O/N`, invalidates TanStack Query keys per §15 event (`lib/socket-invalidation.ts`) and refetches everything on reconnect. Login (§11.1) redirects by role; Doctor and Diagnostics are placeholders. Staff Desk (§11.2):
  - **Register**: phone lookup with autofill, last visits, Follow-up auto-tick and the duplicate block with a link; §8.2 fields; the result card (§8.9) with red-flag banner, keep-in-OPD reason, band change + reason, Confirm; 80 mm slip with QR (§12.3); Emergency handoff panel.
  - **Queues**: tabs, New + Review lanes with CALLED → room, tags, counters, Change band, View details.
  - **Check-in**, **Missed** (countdown, Rejoin), **Roster**. Stats, Audit and Demo are placeholders.
  - Keyboard flow per §11.2a. Every UI string is in `en.json` / `hi.json`, including the 5a components.
  - New design-system parts, all in `/dev/styleguide`: TagChip, ConfidenceBadge, BandSelector, ChoiceGroup, ReasonPicker, SymptomChipPicker, Tabs, CollapsiblePanel, Countdown, Notice / page states, QrCode, Slip.
  - Server: the §17 additions below. `npm run e2e -w client` (Playwright, 3 tests, reseeds first). `npm run shots` gained `--login`, `--size` and `--api fail|hang`.
  - Tests: 493 server (9 new), 71 client (41 new).

- **Prompt 5 review fixes (2026-11-18):** (1) Route guards no longer render a blank page: "Checking your session…" while `/auth/me` is pending; any failure other than 401 shows "Couldn't check your session. Retrying…" with Retry now + Sign out, and re-checks every 5 s (`SESSION_RETRY_MS`). AuthProvider exposes `isError`/`refetch`; the guard logic is `sessionGate()` in `lib/auth.ts`. (2) Follow-up auto-tick uses the same name guard as `findDuplicate` (a family member on the same phone isn't ticked). (3) Check-in search refetches on the 60 s live-list interval (`lib/live-query.ts`); §15 socket rooms unchanged. (4) `--slip-bg`/`--slip-fg` tokens for the slip and the QR fill; a test now fails on any raw palette class, hex or rgb() in `src/`. `npm run shots` gained `--auth fail|hang` (forces `/api/auth/me`). Tests: 493 server, 151 client (80 new, most of them the per-file colour scan), 7 e2e (4 new in `e2e/session.spec.ts`).

- **Prompt 6 — Doctor View (2026-11-18):** `/doctor` (§11.3) replaces the placeholder. Code: `client/src/pages/doctor/`, pure logic in `lib/doctor.ts`.
  - **Top bar:** name, dept, room, the status toggle (disabled with a Busy chip while a patient is active) and 4 counters.
  - **Left panel:** live New and Review lanes. Reviews reserved to me come first with a "Yours" chip; reviews reserved for another doctor show "Reserved for Dr X until 10:42". Rows show token, name, age, band, tags, waited time and top reason. The big Call next button says why it is disabled. The row menu opens Call specific (reason ≥ 5 chars).
  - **Right panel:** CALLED (timer since call, Start consult, Not here); consult (masked phone, triage card, expandable history, prefilled chief complaint, notes, advice; Complete, Order tests, Refer, Change band); review (first-consult notes, tests with result-file previews and Open, review notes and advice; Complete, Order more tests, Refer). Two labelled empty slots: fusion viewer (Prompt 10) and case history summary (Prompt 12).
  - **Sockets:** joins `dept:{own}` + `doctor:{own id}`.
  - **New design-system parts** (all in `/dev/styleguide` → Doctor View parts): `YoursChip`, `ElapsedTimer`, `ReservedSlot`, `ResultFiles` (Bearer blob fetch), `ui/dropdown-menu`. `ChangeBandDialog` moved to `components/` and is shared with the Staff Desk.
  - **Fix:** `cn()` now knows the custom type scale (`text-public`, `text-table`, …). tailwind-merge was reading these as colours and dropping the real text colour, e.g. the white label of a `size="touch"` button.
  - **Tests:** 498 server (5 new), 194 client (43 new), 8 e2e (`e2e/doctor-view.spec.ts` new).

- **Prompt 6 review fixes (2026-11-18):**
  1. Review lane "Yours" / "Reserved for …" use the server's §7.3/E8 rule (`reservationHolds` in `lib/doctor.ts`): the preferred doctor must be on today's roster and not OFF_DUTY (BREAK keeps it). The page passes the roster in.
  2. Triage card: "Changed by staff" and its reason only when `triage.changedByStaff`. Any other difference reads "Band now Urgent · Suggested Routine" (`triageBandNote`).
  3. Change band: new §4.2 scope `ownPatient`. A DOCTOR may change the band only on their own CALLED/IN_CONSULT patient, otherwise 403 (`NOT_YOUR_PATIENT`). Staff unchanged.
  4. Review screen has the case summary slot and the expandable History (§8A.2).
  5. Earlier reviews of the visit show read-only. Review notes/advice are appended on the server under "Review — 19 Nov, 10:42" (`services/visits/reviewNotes.ts`); the first review gets a heading too.
  6. Order tests and Refer save `chiefComplaint`, `notes`, `advice` from the screen (see §17 additions).
  7. Toasts sit top-right under the top bar.
  8. Slot copy: "Fused MRI + PET view appears here for neuro reviews", "Case history summary appears here".
  9. E2E: Order more tests and Refer from the review screen, the second review, toast position.
  - Hands-on check of the Staff Desk passed. Hindi drafts (Prompt 5b) reviewed and approved.
  - **Tests:** 507 server (9 new), 199 client (5 new), 8 e2e (doctor-view extended).

- **Prompt 7 — Patient page, TV board, voice, rules, LAN (2026-11-18):**
  - **Patient page** `/p/:publicId` (`pages/patient/`, logic in `lib/patient-status.ts`):
    - Status card for every status and outcome (WAITING, CALLED, IN_CONSULT, MISSED with a mm:ss countdown, TESTS_PENDING with location + floor + Pending/Done, REPORTS_READY, and COMPLETED treated / emergency / no-show / expired / day-end). Referral follows the new visit with "You were referred to {dept}. This is your new token."
    - Full-screen CALLED alert; the beep and vibration are unlocked by "Turn on alerts". Plus the almost-your-turn banner, the 8-step timeline, "Reconnecting…" (E25) and the Rules link.
  - **TV** `/tv?dept=M,O` (`pages/tv/`, `lib/tv.ts`):
    - Rows: dept, Now calling (newest ≥ 120 px with a teal bar for 10 s from `calledAt`, then 2 earlier calls), Urgent care / General / Reports review with 8 tokens each at 44 px.
    - Bilingual labels, "Doctors on break — your place is safe", an EN/HI ticker every 8 s, and Enable sound → Sound on/off (E28).
  - **Voice** (`lib/speech.ts`, `hooks/use-speech.ts`): tokens read character by character. Hindi rooms are spoken as numbers ("एक सौ दो"), English rooms digit by digit. Order comes from `ttsOrder`; hi-IN/en-IN voice, else that language, else the default. A FIFO queue that never overlaps, with a 15 s guard against a lost `onend`.
  - **Rules** `/rules` + `GET /public/rules`: 10 rules built from Settings (`services/public/rules.ts`), shown in the selected language. Print gives one bilingual A4 poster (named `@page poster`).
  - **LAN:**
    - Vite `host: true`, and `npm run dev` prints "AROGYAflow on this Wi-Fi: http://192.168.x.x:5173" plus the QR base.
    - The slip QR uses `PUBLIC_BASE_URL` (env or `.env`), defaulting to the LAN address (`client/scripts/lan.ts`).
    - The server listens on 0.0.0.0. Phones need only :5173 (the API goes through the proxy).
  - **Toasts:** at most 2 (`lib/toast-queue.ts`).
  - **Fix:** `useLiveUpdates` refetches on every connect, the first one included. An event sent between the first fetch and the room join was lost (found by the E25 e2e).
  - **Tests:** 520 server (13 new), 252 client (53 new), 22 e2e (14 new):
    - `e2e/public.spec.ts`: live ahead, CALLED ≤ 1 s, TV Now calling, referral redirect, language after reload, TV privacy scan, E28, rules EN/HI, E25.
    - `e2e/public-shots.spec.ts`: every status × EN/HI at 390×844, TV busy/break/empty, rules phone + A4 PDF (asserts one page). Shared API helpers moved to `e2e/helpers.ts`.

- **Prompt 7 review fixes (2026-11-18):**
  1. The CALLED alert is keyed by the latest CALLED time in the timeline (`calledAlertKey`), so CALLED → MISSED → rejoin → CALLED seen offline alerts again.
  2. TV voice catch-up (`createCallAnnouncer`): when the board data changes, calls newer than the last announced one for that dept and ≤ 60 s old are spoken, oldest first. Deduplicated by token + calledAt (a live event and a board row within 15 s are the same call). The first load reads nothing out.
  3. The TV break line is on the dept name row (name · Hindi name on one line); Now calling keeps all 3 calls.
  4. The CALLED overlay shows "Reconnecting…" itself (E25).
  5. The TV highlight uses the server clock: `clockOffsetMs` from the response Date header (`apiFetch` `onResponse`). It also runs 10 s from the visit:called event.
  6. Timeline steps from another IST day show the date first: "16 Nov, 19:19" / "16 नवंबर, 19:19".
  7. Patient-facing Hindi says "पंजीकरण (पर्ची) काउंटर" in hi.json, the rules/poster and the G-REG room name. There are tests in both i18n-sync and rules.
  - **Tests:** 521 server, 269 client, 25 e2e. New e2e: the repeat alert (checked to fail without the fix), "Reconnecting…" in the overlay, break line placement, and shots of the overlay offline and an earlier-day timeline.
  - **Seed check:** today has 0 WAITING in every dept (the seed only has past visits). All 6 rostered doctors are AVAILABLE, so the seed is unchanged.

- **Prompt 8 — Diagnostics Desk (2026-11-19):** `/diagnostics` (§11.4) replaces the placeholder. Code: `client/src/pages/diagnostics/`, pure logic in `lib/diagnostics.ts`.
  - Lab / Radiology tabs with counts, test-type filter, token search (ignores case and the dash). The §9.4 worklist uses the server order; the columns are token + band chip, patient, age, test, ordering doctor, ordered (with the date if it was an earlier day) and waiting ("42 min", "3 h 12 min", "3 d 9 h").
  - Order drawer (`components/ui/sheet.tsx`): patient, test, location, doctor, the doctor's note; `FileDropZone` (drag-and-drop or Choose files). Files are checked on their first bytes, size and count with the server's rules, and each rejected file gets its own E23 message. Also an optional result note, **Mark completed**, and **Cancel test** with a required reason. Server errors show in the drawer. Focus goes back to the token that opened it.
  - "Recently completed today" (new endpoint, below) and a labelled empty "Fusion status" slot under the worklist. Live through the `diagnostics` room (`tests:changed` → `qk.diagnostics`), "Reconnecting…" when offline.
  - `apiFetch` sends `FormData` as multipart. Styleguide → Diagnostics parts (Sheet, FileDropZone). The unused `RolePlaceholder` was removed.
  - **Tests:** 524 server (3 new), 297 client (25 new), 27 e2e (2 new):
    - `e2e/diagnostics.spec.ts`: Doctor View orders for routine, urgent and priority patients; live rows in §9.4 order; filter and search; E23 (.docx, 10 MB + 1 byte, a PDF for an X-ray); a PDF by a real drop; E16; "All reports ready"; check-in; the review shows both files; the file route needs auth; E17 cancel → reports ready.
    - `e2e/diagnostics-shots.spec.ts`: empty, error and loading states (forced with `page.route`), plus keyboard focus and Esc.

- **Prompt 8 review fixes (2026-11-19):**
  1. The order drawer can't close while Mark completed or Cancel test runs: `onOpenChange` returns early, Esc and outside clicks are `preventDefault`ed, and the X is disabled (`SheetContent closeDisabled`). Busy = `useIsMutating(ORDER_ACTION_KEY)`. The success/error toasts and the stale-order refresh live in `useCompleteOrder` / `useCancelOrder`, so they show even if the drawer has gone. The inline error comes from the mutation's `error`.
  2. `TestOrder.token` (§16 addition below), used by the worklist and "Recently completed today".
  3. Supertest: DOCTOR and STAFF get 403 on `POST /tests/:id/complete` and `/cancel`, and the order stays ORDERED.
  - **Tests:** 527 server (3 new), 297 client, 27 e2e (2 extended). Server: the token survives T12 and a T15 order gets the review token (failed before the fix); the seed backfill. E2E: Esc, an overlay click and the X do nothing mid-upload, then the toast (error and success, failed before the fix); after T12 the completed X-ray keeps its first token. New shot `diagnostics-drawer-busy`.

- **Prompt 9 — Ollama LLM triage, signed preview, benchmark (2026-11-19):**
  - **LLM step** (`services/triage/llm.ts`): `POST {OLLAMA_URL}/api/chat` with temperature 0, the §8.7 JSON schema as `format`, `keep_alive: 30m`, the system prompt (role, every symptom/signal/red-flag key) and 6 few-shot examples (2 en, 2 Hinglish, 2 hi). Model from Settings `llmModel` on every call. `runTriage` aborts the request at `llmTimeoutMs`; HTTP error, Ollama down, non-JSON or schema failure → FAILED, never blocking. `summary_en` is cut to 20 words. LLM signal keys (e.g. SWEATING) feed the §8.5 rules. Warm-up on start: one real request (loads the model and caches the prompt). Env `LLM_MODE=ollama|off`, `OLLAMA_URL`; `/api/health` reports `llm`.
  - **Signed preview** (`previewToken.ts`, closes the Prompt 4 known issue): `POST /triage/preview` adds `previewToken` (HMAC-SHA256 over the canonical input + the exact result, key derived from `JWT_SECRET`, 15 min) and `previewExpiresAt`. With `llmStatus: OK`, `/visits` and `/visits/emergency` need the token and the server stores its signed result: 400 `TRIAGE_TOKEN_REQUIRED`, `TRIAGE_EXPIRED`, or `TRIAGE_MISMATCH` (bad or other token, changed input or result). SKIPPED/FAILED keep the exact rules-only match. Stored reasons now include rules matched through LLM symptoms.
  - **Staff Desk §8.8:** MEDIUM shows the amber "Check symptoms" hint with the symptoms found; LOW shows "Nurse please check" and preselects no band (Confirm says "Choose a band." and focuses the selector, AC5). The token is sent beside the result; a 400 that means "run triage again" marks the result stale with its own message. `BandSelector` accepts `null`.
  - **Keywords warm-up** (§8.10): the first keyword check after a start took ~0.2 s (Latin) / ~0.5 s (Devanagari) while V8 compiled the regexes. `warmUpKeywords()` now runs at server start.
  - **Benchmark** (`npm run bench:triage`, `eval/triage_eval/`): 30 sentences (10 scenarios × en/Hinglish/hi, 12 with red flags), qwen2.5:3b, llama3.2:3b and phi3:mini, each with a `plain` and a `vocab` prompt. **Chosen: `llama3.2:3b` + `vocab`** (Settings default, the live local Settings doc, `SERVER_PROMPT`): 56.7% symptom exact (tied best), 100% LLM red-flag recall, median 2.43 s, p95 3.31 s. Pipeline (keywords ∪ LLM): 76.7% symptom exact and 100% red-flag recall, vs 73.3% / 66.7% for keywords alone. qwen2.5:7b not pulled (8 GB Mac). Results and findings: `eval/triage_eval/results/REPORT.md` + CSVs.
  - **Prompt 8 fix:** a failed Mark completed / Cancel test shows its error only inside the open drawer; the toast is only for a drawer that has already closed (`lib/open-order-drawers.ts`).
  - **Tests:** 600 server (73 new: `llm.test.ts` with a fake fetch, `previewToken.test.ts`, `routes/triagePreview.test.ts` with a fake extractor, pipeline/confidence/warm-up cases), 306 client (9 new). Server tests run with `LLM_MODE=off` and never call Ollama. E2E: Playwright starts the server with `LLM_MODE=off`, and `global-setup` refuses a reused server with the LLM on. New `e2e/triage-confidence.spec.ts` (LOW/MEDIUM on the real server; OK, FAILED and an expired token mocked with `page.route`); `diagnostics-shots` now expects no toast while the drawer is open.

- **Prompt 9 review fixes (2026-11-20):**
  1. **Token always required** (security): `llmStatus` is a client field, so an OK preview relabelled FAILED with the rules-only fields could drop an LLM-only red flag. `/visits` and `/visits/emergency` now need `previewToken` for every llmStatus and store the signed result; the rules-only floor stays as a second check (`verify.ts`). Supertest: "a snake bit me" (BITE from the LLM only) resubmitted as FAILED rules-only → 400 without the token, 400 with it, 201 with the genuine body and BITE stored.
  2. **Summary guard** (`summaryGuard.ts`, pure): the pipeline drops `summaryEn` when the summary names a symptom, signal or direct red flag (keywords + a check-only vocabulary: breath*, chills, nausea, tired*, chest/seene, …) that isn't in the chips or the free text (since changed to the merged facts, see below). A dropped summary is noted as `llmRaw.summaryDropped`, and the Doctor View falls back to its deterministic prefill. New system-prompt rule: "summary_en may only restate what the patient said; never add symptoms."
  3. A non-OK result never carries `summaryEn`; a SKIPPED one never carries `llmRaw` (`dropNonOkLlmFields`, in `runTriage` and on store).
  4. Benchmark: S05 (fall + swelling) and S07 (cardiac) replaced by a rash and a RESPIRATORY scenario; still 4 red-flag scenarios. `cases.test.ts` fails if a scenario shares a red flag or 2 symptoms with a few-shot example.
  5. Benchmark timing: a timed-out or errored call counts as the 30 s call timeout in the median, p95 and > 3 s / > 6 s (`stats.ts`; it used to fall back to the pipeline's ~0 ms). Models with errors are marked ⚠. New "Summary dropped" column.
  - Re-run: the old rule (best symptom exact) picked `qwen2.5:3b` + `vocab` (73.3% symptom exact, but 50% LLM red-flag recall). Replaced by the red-flag rule below.
  - Smoke test (real Ollama, qwen2.5:3b, 1.5 s): "subah se seene mein bahut tez dard hai, pasina aa raha hai" → CARDIAC, URGENT, stored summary "Severe chest pain with sweating for 1 day".
  - **Tests:** 624 server (24 new, incl. 6 in `eval/triage_eval/*.test.ts`, now run by the server Vitest), 306 client, 29 e2e (staff-desk spec sends the token).

- **Model choice by red-flag recall; summary guard uses merged symptoms (2026-11-20):**
  1. New §8.7 rule (`recommend` in `eval/triage_eval/stats.ts`): within the latency limits, the LLM's own red-flag recall first, then pipeline symptom exact, F1, p95. The LLM is the safety net for red flags the keywords miss. **Chosen: `llama3.2:3b` + `vocab`** (Settings default, live Settings doc, `SERVER_PROMPT`): 100% LLM red-flag recall, 70% pipeline symptom exact, median 1.54 s, p95 1.98 s.
  2. The summary guard checks against the merged facts (chips ∪ keyword hits ∪ LLM-extracted symptoms, signals and final red flags) plus the check-only vocabulary on the free text. "With rapid breathing" is still dropped; "knee pain" for "knees hurting" with JOINT_PAIN extracted is kept. Summary dropped: llama 0/30, qwen 3/30 (was 30% / 33.3%).
  3. `npm run bench:triage -- … --merge --run "<label>"` re-runs some configurations and keeps the rest (Run column; `*` marks summary-dropped figures from the earlier guard). The script keeps REPORT.md's hand-written Findings section. Only the two vocab configurations were re-run.
  - **Tests:** 629 server (5 new: the rule, the CSV reader, the knees case at guard and pipeline level), 306 client, 29 e2e.

- **Prompt 10 — fusion service, trigger, viewer, diagnostics status (2026-11-20):**
  - **fusion-service** (FastAPI, `.venv`): `GET /health` → `{ok, model, device}`; `POST /fuse` (multipart `mri`, `pet`, `method=model|average`) → `{fusedImageBase64, metrics, method, model, ms}`. §10.3 preprocessing in `app/preprocess.py` (256×256, MRI gray, PET BGR→YCrCb, fuse Y, put Cr/Cb back). SwinFusion loads once at startup with a warm-up, on MPS (else CPU, `FUSION_DEVICE` overrides), one inference at a time. Metrics in `app/metrics.py` (numpy/OpenCV only). 400s with `{error:{code,message}}` naming the field: `UNSUPPORTED_TYPE`, `UNREADABLE_IMAGE`, `MISSING_FILE`, `BAD_METHOD`, `FILE_TOO_LARGE`. `FUSION_MODEL=off` skips the model (average only; `method=model` → 503).
  - **One command:** `npm run dev` also runs `fusion-service/run.sh` (third process, magenta). Without a venv or weights it prints how to fix it and idles, so the server and client keep running. The server logs "Fusion service: up at … (swinfusion, mps)" once the service answers, or "down … marked FAILED; originals still shown" after 60 s.
  - **Server** (`services/fusion/`): `pickFusionPair` (pure; latest COMPLETED MRI and PET with an image, first image of each), `httpFusionClient` (zod-checked, swappable with `setFusionClient`), `runFusion`. The claim is atomic (`findOneAndUpdate` on the allowed statuses, old `fusion` unset); the call has Settings `fusionTimeoutMs` (own AbortController + race). It writes `uploads/{visitId}/fusion.png` (tmp + rename) and sets READY + metrics, or FAILED on any error (E21). `fusion:changed` goes to `doctor:{preferredDoctorId}` (+ `doctor:{doctorId}` if different) and `diagnostics` on every change. The trigger runs after an MRI/PET upload commits, fire-and-forget. `FUSION_METHOD=model|average` env (default model). At start, stale PENDING → FAILED.
  - **Routes** (§17.8): `POST /fusion/:visitId/run` (DOCTOR, TECHNICIAN; 202; 409 `FUSION_NOT_FAILED` / `NO_FUSION_PAIR`), `GET /fusion/:visitId/image` (DOCTOR; `private, no-store`; 404 `FUSION_NOT_READY`).
  - **Doctor review screen** (`pages/doctor/fusion-viewer.tsx`, logic in `lib/fusion.ts`): MRI | PET | Fused, equal squares on black, one zoom (1–4×, buttons + drag to pan) for all panels; the blend slider (0 = MRI, 100 = PET; PET laid over MRI with that opacity) beside a same-size Blend panel; "AI-fused image — visual aid only, not a diagnosis" + "AI · verify" + the fusion status chip; collapsible Technical details (4 metrics, meaning, better, model, time). PENDING: originals + "Fusing MRI and PET…"; FAILED: originals, "Fusion unavailable", Try fusion again. NOT_APPLICABLE: no section (E22). Images come through the Bearer blob fetch (`hooks/use-authed-image.ts`, moved out of `result-files`).
  - **Diagnostics Desk:** `fusion:changed` PENDING → "Fusion started" toast (with the token when known). The old slot is now "Fusion today": token, patient, time, chip (Fusion pending / ready / failed), Try fusion again when failed. MRI/PET rows in Recently completed carry the same chip. New status kind `fusion` (`FUSION_STATUS_META`), tokens `--image-well` / `--image-well-fg`.
  - **Smoke test, real SwinFusion** (MPS, `npm run dev`, Ollama loaded too): pair 25015 through the API → READY 3.3 s after the uploads; `ms` 2700; EN 4.62 bits, SSIM 0.249, MI 2.91 bits, Qabf 0.842. Direct `/fuse`: model 1.8–2.1 s, average 2 ms (EN 3.59, SSIM 0.759, MI 3.38, Qabf 0.469). Service start 23.4 s with the LLM warming up at the same time (7 s alone).
  - **Screenshots** (`e2e/fusion-shots.spec.ts`, 1366×768), reviewed twice against arogya-ui §1/§6. Fixed after the first pass: Technical details was a card inside the fusion card (now a full-width section with a top divider); the slider used brand teal (now neutral); the zoom readout was cramped; the slider block floated mid-row (now top-aligned with the Blend panel); the Fusion today caption claimed "both completed today".
  - **Tests:** 37 pytest (`npm run test:fusion`), 675 server (46 new: pair, client, service with a fake client incl. timeout / closed port / concurrent claim / E18 / stale PENDING, routes incl. permissions and the §17 additions), 324 client (18 new), 31 e2e (2 new: `fusion.spec.ts` with a real AANLIB pair, `fusion-shots.spec.ts`; doctor-view, diagnostics and diagnostics-shots updated).

- **Prompt 10 review fixes (2026-11-21):**
  1. **Decompression bomb:** the service reads width/height from the PNG IHDR / JPEG SOF header before decoding and refuses > 4096×4096 (`400 IMAGE_TOO_LARGE`) or an unreadable header. The body is capped while it streams (`413 REQUEST_TOO_LARGE`; Content-Length checked first) and each part's size is checked before it is read (`400 FILE_TOO_LARGE`). The server's upload check (E23) refuses the same: "scan.png is 20000×20000 pixels; images must be at most 4096×4096".
  2. **Wrong pair fused:** READY stores `fusion.sources` (the fused orders/files) and a `runId`; `GET /visits/:id` returns `fusionSources` from them when READY. After every run the pair is reloaded; if an upload landed while PENDING, the visit is claimed again and fused with the newest pair (`executeUntilCurrent`, max 5 follow-ups).
  3. **Stale fused image:** the client caches the fused PNG per run (`['fusion-image', visitId, runId]`, fetched with `?run=`), and `fusion:changed` PENDING/FAILED removes the visit's cached images (`keysToRemoveForEvent`).
  4. **Non-square images:** each image is padded to a centred black square before the 256×256 resize (no stretching). The viewer already used identical square wells; the fit is now explicit (`object-contain object-center`) and tested.
  - Fixes 2–4 were checked by reverting each one: its new test fails without it (fix 1's tests block decoding outright).
  - **Smoke test, real SwinFusion** (MPS, `npm run dev`): pair 25015 through the API → READY 2.3 s after the uploads; `ms` 2188; EN 4.62 bits, SSIM 0.249, MI 2.91 bits, Qabf 0.842 (unchanged: the pair is square); `sources` = the uploaded orders. Direct `/fuse`: 1.72–1.73 s. A 20000×20000 PNG header → 400 IMAGE_TOO_LARGE from the live service.
  - **Tests:** 50 pytest (13 new), 684 server (9 new), 327 client (3 new), 32 e2e (`fusion-rerun.spec.ts`: the old image never appears during a re-run; a 256×128 pair lines up in the viewer).

- **Prompt 11 — fusion evaluation (2026-11-21, §10.7, §25.4):** `eval/fusion_eval/`, `npm run eval:fusion`. These results replace all earlier fusion figures.
  - **Two steps:** `fusion_eval.py` runs in `fusion-service/.venv` and imports `fusion-service/app` (decode, §10.3 preprocessing, fusers, recombine, §10.5 metrics), so the numbers are the live service's. Pair 25015 reproduces Prompt 10 exactly. `summarize.py` runs in the new `eval/.venv` (`npm run eval:setup`) and writes `results/summary.csv`, `results/tables.md` and `results/grid.png`. Hand-written `REPORT.md`.
  - **Methods:** SwinFusion (MPS), averaging and max selection (`max(MRI, PET Y)`, eval only), on all 20 AANLIB pairs. Each is scored raw and with a **background mask**: the fused pixel is set to 0 where MRI ≤ 10 and PET Y ≤ 10 (every method alike; sensitivity check at 0 and 20).
  - **Results:**

    | Scoring | Method | EN | SSIM | MI | Qabf |
    |---|---|---|---|---|---|
    | Raw | SwinFusion | 6.18 | 0.362 | 3.46 | 0.781 |
    | Raw | Averaging | 5.22 | 0.664 | 4.36 | 0.441 |
    | Raw | Max selection | 4.82 | 0.699 | 5.28 | 0.758 |
    | Masked | SwinFusion | 5.26 | 0.706 | 3.43 | 0.777 |
    | Masked | Averaging | 4.99 | 0.662 | 4.15 | 0.445 |
    | Masked | Max selection | 4.56 | 0.699 | 5.03 | 0.753 |

    - **§2.3:** not met raw (EN and Qabf, 2/4). Met with the mask against both baselines (EN, SSIM and Qabf, 20/20 pairs each, Wilcoxon p < 0.001). MI is lost on 20/20 pairs in both scorings.
    - **Time:** SwinFusion 1.70 ± 0.02 s per pair on MPS; baselines ~1 ms; load + warm-up 5.1 s.
  - **New npm scripts:** `eval:setup`, `eval:fusion`, `test:eval` (eval pytest, run from `eval/`). CLAUDE.md lists `test:eval` and includes it in the full suite.
  - **Tests:** 16 eval pytest (mask; mean ± std, wins, Wilcoxon against scipy, the 3-of-4 rule), 50 fusion pytest, 684 server, 327 client.

- **Prompt 14 — queue simulation (2026-11-21, §25.1):** `eval/queue_sim/`, `npm run eval:queue` (about 2 s).
  - **Settings:** `export_settings.ts` (tsx) writes `settings.json` from `SETTINGS_DEFAULTS`. The simulator reads only that file.
  - **Port and cross-check:** `ordering.py` is a line-by-line port of `computeNewLaneOrder`, `computeReviewLaneOrder`, `isReviewCallableBy`, `callableReviews` and `chooseNext`. `make_golden.ts` runs the real server functions on seeded fixtures and writes `golden.ndjson`:
    - 300 New-lane sets with score ties, the cap boundary, equal arrivals and missing tokens, plus two non-default Settings
    - 150 review sets with reservations
    - 200 chooseNext cases
    - 80 multi-doctor call sequences with a moving clock

    `test_golden.py` requires identical order and bit-identical scores. Breaking the cap (≥ → >), the interleave, BREAK keeping a reservation, the capped-first rule or the token tie-break each fails it.
  - **Simulator** (`sim.py`, SimPy):
    - One department, arrivals for 240 min (registration window from Settings). Doctors call until the queue is empty.
    - 15% reviews; bands 15/35/50; lognormal consult (Settings means 5/2 min, CV 0.5).
    - 2 or 3 doctors pull from one queue, each with their own interleave counter. Reviews are reserved 30 min for a random preferred doctor.
    - FIFO = one arrival-order queue. Both policies see the same patients per seed.
  - **Scenarios** (`run_sim.py`): ρ 0.70 / 0.85 / 0.95 / 1.05 for each doctor count, plus 40 / 55 / 70 arrivals/h, 20 seeds each. Outputs: `per_seed.csv`, `summary.csv`, `tradeoff.csv`, `tables.md` (the routine cost sits next to the urgent gain), the per-band bar charts at ρ 0.85 and 0.95, and the per-band wait ECDFs.
  - **Results:**
    - Urgent median −52 to −92% vs FIFO up to ρ 1.05.
    - Routine cost at ρ 0.85: median +2 min, p90 +7–8 min. At ρ 0.95: +5 min and +11–12 min.
    - Routine maximum ≤ 42 min at normal load (20/20 seeds) and ≤ 75.2 min up to ρ 1.05.
    - **§2.3:** both criteria pass up to ρ 1.05. The urgent criterion **fails in deep overload** (2 doctors at 55/70 per hour, 3 doctors at 70 per hour): capped patients go ahead of Urgent (§7.2), so the order becomes FIFO.
  - **Tests:** 771 eval pytest (16 fusion; 755 queue: 732 golden, 10 ordering, 13 simulator), 50 fusion pytest, 684 server, 327 client. `test:eval` regenerates `settings.json` and `golden.ndjson` first. `npx tsc -p eval/queue_sim/tsconfig.json` typechecks the tsx scripts.
  - **Also in this commit:** `fusion_eval.py` writes `run_info.json` with short arrays on one line, so `npm run format:check` passes for the whole repo.

- **Fusion service: background mask** (2026-11-22, follows the Prompt 11 report):
  - `fusion-service/app/masking.py` (moved from `eval/fusion_eval/`; numpy only). `/fuse` sets the fused Y to 0 where MRI and PET Y are both ≤ `BACKGROUND_THRESHOLD` (10), for both methods, before recombining colour. Metrics are on the masked Y.
  - The eval imports the mask from there and still calls the fusers directly, so "raw" is unmasked. Re-run: all 240 metric rows identical to the committed CSV (only timings differ; the committed results were kept).
  - Doctor Technical details: "Background outside the head set to black (threshold 10)" (fusion e2e checks it).
  - Smoke, real SwinFusion on MPS, pair 25015 via `/fuse`: EN 4.62 → 3.51, SSIM 0.249 → 0.795, MI 2.91 → 2.80, Qabf 0.842 → 0.831 (raw → served); 64% background; 1.7 s.
  - Tests: 56 fusion pytest (+6), 771 eval, 684 server, 327 client; fusion e2e 3/3.
- **Fusion mask: pure black background** (2026-11-22): masked pixels also get Cr = Cb = 128 (`neutralise_chroma`), so they recombine to exactly (0, 0, 0). Before, the PET colour map's dark blue (Y ≤ 10, e.g. BGR 90,0,0) kept its chroma on 1–8% of background pixels (max 80). Pair 25015 with real SwinFusion: background max 0; metrics unchanged (luminance only). Tests: 60 fusion pytest (+4); fusion e2e 3/3.

- **Prompt 12 — case history from records, structured part only (2026-11-23, §8A):** scope cut by you. The AI summary (§8A.6–§8A.9) moved to Phase 2.
  - **Server** (`services/summary/`, pure + a loader):
    - `buildInput.ts` (§8A.4): previous visits of the patient (all depts, current visit excluded) within `summaryLookbackDays`, newest `summaryMaxVisits`. Excluded: NO_SHOW, NOT_SEEN_DAY_END and not-yet-seen visits (WAITING/CALLED/IN_CONSULT/MISSED). EXPIRED is included (approved Q1).
    - Age and gender only (no name/phone), text fields cut to `summaryFieldCharLimit`, file names only. Refs V1 = oldest. Also builds the `refMap` and a SHA-256 `inputHash` of canonical JSON, ready for the Phase 2 cache. No prompt cap yet (Phase 2).
    - `facts.ts` (§8A.5): counts, timeline (newest first; a referral chain is kept as one group, E34), tests history, open items (test pending, review expired, referral not completed, earlier red flag / Emergency redirect) and "not recorded" (empty chief complaint / notes / advice of a consulted visit, completed test without a result note). Every item carries its ref and visitId.
    - `summary.service.ts` `getCaseHistory`: facts rebuilt on every request, so it is never out of date.
  - **API:** `GET /visits/:id/summary` → `{ firstVisit, facts, summary: null, stale: false }`. New permission `caseSummary` (DOCTOR, any doctor, like History).
  - **Doctor View:** the "Case history (from records)" card (`pages/doctor/case-history-card.tsx`) replaces the empty slot on the consult and review screens. It is not labelled AI and has no AI tag. It shows:
    - the counts line ("5 previous visits (Jan–Oct 2026) · Neurology ×4 · General Medicine ×1") and "N older visits not included"
    - open items (amber notice) or "No open items."
    - Visits and Tests history tables
    - "Not recorded: …" and a source note
    - "First visit — no previous records." (E30)
    - loading and error states
  - **Chips:** every line has a `[V2 ↗]` chip that expands that visit in History, scrolls to it, focuses its header and outlines it for 2 s (instant jump, no smooth scroll: arogya-ui §1) (`history-nav.ts`; History is now controlled). A chip whose visit isn't in the History list is disabled.
  - `ReservedSlot` removed (no slots left). The styleguide → Doctor View parts shows the card with sample facts (`pages/dev/case-history-fixtures.ts`).
  - **Screenshots** (1366×768, `e2e/case-history.spec.ts` → `.shots/case-history-*`): ready, card body, tests, chip → History, loading, error, first visit, plus the styleguide card. Reviewed against arogya-ui §1/§6. Nothing banned, and no overflow with "Dr. Venkatasubramanian Raghunathan". Fixed after the first pass:
    - the referral-chain rule only showed on the chain's first row (TableBody clears the last row's borders; the rule now sits on the cell)
    - "Neurology · Dr. Neha Mehta" wrapped mid-name (the doctor now has its own muted line)
    - the error copy now says the visit list below still works
  - **Tests:** 726 server (42 new: `buildInput.test.ts`, `facts.test.ts`, `routes/summary.test.ts` incl. 403 STAFF/TECH, 401, 404, no name/phone, EXPIRED in / NO_SHOW out; permission matrix), 339 client (12 new, `lib/case-history.test.ts`), 33 e2e incl. the new `case-history.spec.ts` (Gurpreet: counts, E34 chain, chips expand + scroll + focus History, loading/error, first visit) and `doctor-view.spec.ts` (card on the review screen), 60 fusion, 771 eval.

- **Prompt 12 review fixes (2026-11-23):**
  1. REVIEW-lane visits are always included (WAITING/CALLED/IN_CONSULT/MISSED and NO_SHOW keep the first consult's notes, tests and fusion); the not-seen statuses and NO_SHOW/NOT_SEEN_DAY_END exclude NEW-lane visits only. One predicate `wasSeen` (`services/summary/seen.ts`).
  2. "First visit" is decided before the `summaryLookbackDays` filter; visits past the lookback count in `omitted`. A patient whose only visits are older sees "No recent previous visits. N older visits not included." (new card state `olderOnly`), not "First visit".
  3. A referral is done once its target was seen (`wasSeen`): TESTS_PENDING, REPORTS_READY, EXPIRED and a waiting review count; NO_SHOW, NOT_SEEN_DAY_END and NEW-lane WAITING/CALLED/IN_CONSULT/MISSED stay open. `RefLink` gained `lane`.
  4. A REVIEW-lane visit counts as consulted for "not recorded".
  - **PRD §8A scoped to v0.1:** note at the top of §8A; AI-only parts marked *(Phase 2)*; §8A.4 includes EXPIRED and review-lane visits; AC28–AC34 rewritten for the structured card; the two API differences under the §8A.12 §17 row; "LLM case summary (AI prose)" added to §27.
  - **Tests:** 734 server (9 new, each checked to fail on the old code), 339 client (olderOnly state), e2e case-history + doctor-view pass.

- **Prompt 13 — Stats, Audit, Demo mode (2026-11-23, §19, §20, §11.2 f–h):**
  - **Stats** (`/staff/stats`, `services/stats/`): `computeStats` (pure) + loader; `GET /stats/today?dept=` (overall + `byDept`; doctors own dept). Counts, waits per band and Review (first call per visit and lane, from the call audit), capped, band changes (staff/doctors), specific calls, confidence mix, LLM fallback, consult time. Page: dept tabs, plain numbers and tables, one Recharts bar chart (dataviz skill: one validated hue `--chart-series` = blue-600, no legend, value at the tip, hairline grid, hover tooltip; the table is the table view).
  - **Audit** (`/staff/audit`): filters (from/to IST days, action, dept) and the page in the URL, 50 per page, rows "who · what · token · reason", a Simulated tag.
  - **Demo** (`/staff/demo`, `services/demo/`, STAFF only, off by default): Preload morning (40 arrivals, one per 2.5-min slot over the last 100 min, registered oldest first at their arrival time), Start/Stop/Reset, arrival interval, band and dept mix (each 0–100, sum 100; 0% keeps a dept free: "Set a department to 0% to keep it free for live patients."), real-triage toggle, auto-doctors / technician / check-in. 60 templates (20 EN, 20 Hinglish, 20 hi; each checked against rules-only triage at both ends of its age range). Bots go through the same services: `previewTriage` (shared with the route, signed token) → `registerPatientVisit`/`registerEmergency`, the §6.3 transitions, `completeTestOrder` (dataset MRI/PET pairs → real fusion; generated PDF/PNG for other tests), `checkInReview`. Bot doctors write templated notes/advice (§8A.10). Bot timings and choices are hashed from the visit/order id, so they survive restarts and human handovers; `engine.tick(now)` takes a fake clock.
  - **Presence** (`socket/presence.ts`): a doctor is human-driven while a socket is in `doctor:{id}` (the Doctor View joins it with that doctor's JWT) and for 30 s after the last one leaves (a reload doesn't hand the patient to a bot). Logging in alone doesn't count. The Demo page shows Human / Bot / Nobody per doctor.
  - **Reset**: deletes every `isSimulated` Visit, Patient, TestOrder, AuditLog and CaseSummary and the visits' upload folders (results + `fusion.png`), after waiting for in-flight jobs and fusions (≤ 10 s); frees doctors busy with a simulated patient; sets today's `newSinceReview` to 0; puts today's token counters back to the highest real token (removed if none).
  - **Scripts:** `npm run settings -w server -- key=value …` (Settings doc; `key=default`; README "Demo day"), `npm run db:counts -w server`, `npm run demo:soak -w server -- --round full|medicine-free --minutes N`.
  - **Screenshots** (1366×768, `e2e/demo.spec.ts` + `e2e/staff-stats-shots.spec.ts` → `.shots/stats-*`, `audit-*`, `demo-*`), two rounds against arogya-ui §1/§6. Fixed after round 1: uneven last axis tick and "min" on every tick (now clean steps, unit in the title); the Simulated tag wrapped under long action names (columns re-balanced); Demo Start/Preload/Reset were below the fold (moved to the top of Controls); the Status panel shrank to its content and doctor names wrapped; the after-close command is set as code. Round 2: nothing banned, no overflow with "Dr. Venkatasubramanian Raghunathan", empty/loading/error states forced for all three pages.
  - **Also fixed:** `fusion/service.test.ts` waited a fixed 20 ms for a held run; under the heavier suite it raced (now waits for the fake's call; the follow-up test asserts the outcome, not which run produced it).
  - **Tests:** 873 server (139 new: stats compute + route, audit route, demo routes, engine with a fake clock, reset, generator, planner, templates, files, presence, settings args), 374 client (35 new), 37 e2e (2 new), 60 fusion, 771 eval.
  - **Live session:** `npm run dev` with Ollama (llama3.2:3b) and SwinFusion on MPS, after-hours times moved with `npm run settings`, measured by `npm run demo:soak`. 8 GB Mac with 3.6–4.4 GB of swap in use throughout.
    - **Round 1, 10 min, §19.2 defaults, real triage + real fusion** (Dr. Neha Mehta driven as the human and ordering MRI + PET twice):
      - Preload of 40 in 58 s. 28 arrivals, 43 bot calls, 35 consults, 8 tests completed, 4 review check-ins, 1 emergency, 1 not here.
      - No errors: 0 demo errors, 0 server log errors, 0 failed API calls.
      - Triage: 69 of 69 LLM OK, p50 1.38 s, p95 1.79 s, max 2.87 s.
      - Fusion: 2 of 2 READY, SwinFusion 2.15 s and 2.13 s.
      - API p50 / p95: queues 12 / 22 ms, stats 9 / 19 ms, audit 6 / 70 ms (max 636), demo status 4 / 8 ms, human call next 19 / 28 ms.
      - Memory (macOS footprint): server 108–125 MB, fusion service 457–500 MB, Ollama runner 581–598 MB. Flat over the 10 minutes.
      - Reset removed 69 visits, 65 patients, 10 orders, 73 audit entries and 69 folders, and freed 5 doctors. Real counts were unchanged, except 3 real audit entries from Neha's own calls on 3 real patients the e2e had left waiting.
    - **Round 2, 5 min, Medicine at 0%** (fresh seed; Dr. Anil Sharma human; staff registered 3 real Medicine patients during the round):
      - Anil was given exactly M-001, M-002 and M-003, all real.
      - Simulated visits in Medicine: 0 in all 14 samples. The Medicine queue never held a token that wasn't registered live.
      - 53 simulated visits elsewhere. Reset left the 3 real visits and patients and today's M counter at 3.
      - Memory: server 126–170 MB, fusion 422–500 MB, Ollama 595–615 MB.
      - **One stall:** for about 20 s the server sent nothing to Ollama, and the 6 s LLM timer fired late. One simulated triage (32.6 s) and the real M-003 (17.9 s) ended FAILED and fell back to rules, and registration still completed. Likely macOS memory pressure (swap 4.4 of 5.1 GB) pausing the node process; not proven.
    - The dev database is left freshly seeded plus those 3 real "Live Patient" visits, with the close times back at the defaults.

- **Prompt 13 review fixes (2026-11-24):**
  - **`Visit.consults`** `[{ lane, startAt, endAt, doctorId }]`: appended when a consult ends (Complete, Order tests, Refer, both lanes; `endedConsult` in `visits/consult.ts`), never cleared. Stats consult time and the §7.7 `recentConsultDurations` (now an aggregation over the entries) read it, so a first consult still counts after the review check-in. Seed backfills it (1 entry, 2 for reviewed visits). Resolves the Prompt 2 known issue "a review consult overwrites the first consult's times". `consultStartAt`/`consultEndAt` stay as the current consult's pair.
  - **Audit token:** `audit()` stores the visit's current `lane` and `token` (the review token in the Review lane) in `details`; `GET /audit` shows `details.token` (older entries fall back as before).
  - **Reset counters:** after each `$set`/delete, Reset re-reads the highest real token for that counter and raises it with `$max`. Partial unique indexes on `(date, token)` and `(reviewDate, reviewToken)`; registration, refer and check-in go through `withFreshToken`, which retries on the next counter value after a duplicate-key error (up to 10 tries).
  - **Reset doctors:** after the delete, every BUSY roster row of today whose doctor has no CALLED/IN_CONSULT visit goes back to AVAILABLE (was: only doctors busy with a simulated patient when Reset started).
  - **Tests:** 882 server (9 new + 4 rewritten; all 13 fail on the old code), 374 client, 37 e2e. Dev DB reseeded.

- **Prompt 16 — final acceptance sweep (2026-11-26, PRD §30, §8A.12, §2.3):** a fresh-context subagent checked every criterion against tests, command output and code.
  - **Sweep result:**
    - **AC1–AC34: all PASS.** The Phase-2 §8A ACs are N/A and marked so in the PRD.
    - **§2.3:** 6 of 9 PASS. Fusion was PARTIAL until the PRD recorded the mask; it now PASSES with a note. Red-flag detection and band agreement against doctor labels are PARTIAL (needs a doctor).
    - **No user-facing placeholder text.** The dev styleguide routes are behind `import.meta.env.DEV`.
    - **No unrecorded code/PRD contradictions.**
    - **FAILs:** PRD TBDs and the README.
  - **Fixed:**
    - **PRD TBDs:** `llmModel` = `llama3.2:3b` (§8.7, §18, §23.1); fusion = SwinFusion (§10.2). §28: Q1 staff only, Q3, Q4 and Q6 (No) resolved; Q5 (doctor) stays open. §27 lists patient pre-fill and self check-in.
    - **Fusion mask in the PRD:** §10.4, §10.5 and the §2.3 row now state the background mask and that it was chosen *after* seeing the raw scores (raw 2 of 4 metrics, masked 3 of 4). `eval/fusion_eval/REPORT.md` reports both raw and masked results. §2.3 fusion: **PASS, with the mask (raw results also reported)**.
    - **Overload in the PRD:** §29 gains an overload-risk row (default 3: §7.2 kept as built).
    - **README rewritten:**
      - fresh-Mac setup: `llama3.2:3b`, both venvs, weights, dataset script, Playwright browser, seed and logins
      - every npm script
      - demo-day steps: close heavy apps, reseed, the settings script, Ollama warm-up, Medicine at 0% driven by Dr. Anil, `demo:soak`
    - **§25.3 age/gender swaps:** `eval/triage_eval/swaps.test.ts` (13 tests). It runs 5 cases through the keyword + rules pipeline at ages 8, 30, 50 and 70 and genders M/F/O. Gender never changes the result. Age changes the band only through an age rule (checked to fire: Routine → Priority at 70 by "Age ≥ 65"). A red flag stays Urgent at every age. The LLM never sees age or gender, so the rules pipeline is the whole check.
  - **Tests (re-run after the fixes):** typecheck OK; 895 server, 374 client; 60 fusion pytest; 771 eval pytest; 37 e2e (2.7 min, no flakes); lint and format OK. The sweep also re-ran `eval:queue` and `eval:fusion` in a scratch copy (results identical) and `bench:triage` for llama3.2:3b · vocab (median 1.56 s, p95 1.99 s, 100% LLM red-flag recall).

## Decisions
- TypeScript pinned to `~6.0.3`: typescript-eslint 8 doesn't support TS 7 yet.
- shadcn uses the unified `radix-ui` package (current shadcn default). Button tweaked to the skill: weight 600, no shadow on outline.
- Vitest only in server for now (PRD §23.1 also lists client; add when there's client logic).
- **Fusion model confirmed (2026-11-16): SwinFusion** with its pretrained PET-MRI weights (resolves PRD §10.2 "TBD after spike"). Python 3.11 venv at `fusion-service/.venv`. Only the network file is vendored; weights (55 MB) are gitignored and fetched with `fusion-service/download_weights.sh`.
- Fusion data = AANLIB pairs via github.com/xianming-gu/Havard-Medical-Image-Fusion-Datasets (the Harvard site has no bulk download).
- `llmModel` = `llama3.2:3b` from the Prompt 9 benchmark (was the `qwen2.5:3b` placeholder). JWT 8 h (§11.1, `JWT_EXPIRES_IN`).
- Permission scopes `ownStatus` / `ownDept` / `ownLink` are passed on as `req.permissionScope`; the handlers that own the data (roster, stats, public routes) must enforce them.
- Seeded triage stores §8.2 labels as-is (`1–3 days`, `Moderate`).
- Story patients: Kamla Devi (M; expired review + pending SUGAR), Harjit Singh (O; X-rays), Gurpreet Singh 45 (M→N referral, CT; MRI+PET are ordered live per §6.4). Past REVIEW visits keep `arrivalAt` = review check-in (§16).
- Dates are IST `YYYY-MM-DD` (`lib/date.ts`).
- Prompt 2 answers:
  - Rejoin slot is stored in `rejoinPosition`, decremented on each claim in the same dept + lane. A rejoined patient is placed at the earlier of their natural position and the slot. Ties go by the new `rejoinedAt` (added to Visit).
  - The same insertion applies in the Review lane.
  - `CALL_NEXT` added to the audit actions.
  - §7.7 numbers (clamp 2–15, ×0.8/×1.3, round 5, last 10) are named constants in `estimateWait.ts`.
  - T9 and T10/T15 also free the doctor and set `consultEndAt`.
  - Call specific may take a review reserved for another doctor.
  - Day end follows E24: NEW → NOT_SEEN_DAY_END; REVIEW WAITING/CALLED → REPORTS_READY (reservation cleared); MISSED → NO_SHOW; doctors of closed CALLED visits are freed.
  - T2 visits use lane NEW.
  - A referral copies the original triage, with the doctor's band (default: the original).
  - A doctor status change emits `roster:changed`.
  - Check-in after validity applies T13 and returns 409. T11 fires once no order is `ORDERED` (cancelled counts as done).
- Reservations are checked at query time (preferred doctor OFF_DUTY or not rostered → open), so going off duty needs no write.
- Transition functions take `ctx = { now, actor }`. Doctor actions on a called patient are limited to the doctor who called them.
- `rejoinCount`, `rejoinPosition` and `rejoinedAt` are reset at review check-in (T12), so each waiting episode (NEW lane, then each review) gets its own one rejoin.
- Hindi names (please review): M सामान्य चिकित्सा · O अस्थि रोग · N न्यूरोलॉजी · G-REG पंजीकरण (पर्ची) काउंटर · G-WAIT प्रतीक्षा कक्ष · E-1 आपातकालीन विभाग · 101/102/103/201/202/301 कमरा NNN (matches §14.2 voice text) · L-1 नमूना संग्रह प्रयोगशाला · R-1 रेडियोलॉजी – एक्स-रे · R-2 रेडियोलॉजी – सीटी/एमआरआई · R-3 रेडियोलॉजी – पीईटी

- Prompt 3 triage answers:
  - **Deviations from PRD §8.6 wording:**
    - Breathlessness Mild *or* Moderate → URGENT.
    - Fainting `<1 day` → URGENT "Fainting today"; longer → PRIORITY "Fainting reported earlier".
    - Seizure (not ongoing) → URGENT "Seizure reported".
    - "Fever > 5 days" (age ≥ 65) = `4–7 days` + `>1 week`.
    - Fever `1–3 days`/`4–7 days`/`>1 week` → PRIORITY; `<1 day` → ROUTINE.
    - **New PRIORITY rule:** chest pain at age < 40 → "Chest pain".
    - The two new PRIORITY rows sit at the top of the PRIORITY block, so they never shadow URGENT rules.
  - Reasons: the band comes from the first matching rule, and reasons list every matching rule in that band. "Age ≥ 65" replaces the reasons only when it raises the band.
  - Dehydration "weakness" is a text signal. PREGNANCY_DANGER "severe pain" = Severe severity or a severe-pain phrase.
  - With a red flag: rules are skipped, suggestedBand = URGENT, one reason per flag.
  - Confidence: free text + a chip/keyword hit with the LLM SKIPPED or FAILED → MEDIUM. An OTHER-only chip → LOW.
  - The band thresholds are rule data in `rules.ts`, not Settings (§18 doesn't list them).
  - Day 1 fixes: the red-flag override reason is a `registerVisit` input kept only in the audit entry (§16 has no Visit field). Out-of-enum LLM `severity`/`language` → null (§8.7 "discarded"); wrong types or missing fields → FAILED. `runTriage` reads `llmTimeoutMs` from Settings only when a real extractor is given (tests pass it in). Reasons are trimmed; a blank reason counts as missing.
  - Seed: seeded bands equal the `runTriage` suggestion, except exactly 3 staff overrides, each with a specific `changeReason` in the spec: Savitri Devi (M, PRIORITY→URGENT), Harjit Singh (O, URGENT→PRIORITY), Sukhwinder Kaur (N, PRIORITY→ROUTINE). The seed throws if a band differs from its suggestion without a `changeReason`.
- Prompt 4 answers:
  - **POST /visits trusts the client's `triageResult` only after a rules-only re-run** (`verifyTriageResult`, no LLM). 400 `TRIAGE_MISMATCH` if the inputs differ (including `triageInput.age` ≠ `patient.age`), a rules red flag is missing, or the suggested band is lower. The LLM can only add, so a genuine preview always passes. `POST /triage/preview` returns the full result; the client sends it back as-is.
  - **E1**: a patient's non-COMPLETED visit in the same dept with `date` = today → 409 `DUPLICATE_VISIT` with `error.details { token, publicId }`. On a double-submit race the earliest visit wins and the later one is deleted. NO_SHOW etc. don't block (E14). `HttpError` gained optional `details`.
  - Patient = same phone + name (trimmed, case-insensitive), else a new Patient; age and gender are refreshed.
  - `FOLLOW_UP` tag from `followUp`; `NURSE_CHECK` when confidence is LOW (E11).
  - `/visits/emergency` requires `deptCode` (Visit needs one). `/visits/:id/keep-in-opd` is **not built**: overrides go through `/visits` with `redFlagOverrideReason`.
  - **E29 catch-up**: past dates come from open WAITING/CALLED `arrivalAt` and MISSED `missedAt`. Each is closed with `closeDay(..., { cutoff: start of the next IST day })`, so post-close arrivals on that day close too; today is never caught up. Today's T16 runs every tick after `opdCloseTime` (idempotent). `closeDay` refuses a future cutoff.
  - The 60 s period is a named constant (§18 gives it in prose, not as a key). Reservation expiry clears `reviewReservedUntil` and emits `queue:changed`.
  - Socket rooms: `dept:*` and `visit:*` are public (TV and patient page; payloads have no personal data). `staff` = STAFF, `diagnostics` = TECHNICIAN, `doctor:{id}` = that doctor (JWT in `handshake.auth.token`).
  - Doctors read only their own dept's queue, audit and stats (403 otherwise). `GET /visits/:id` includes history for DOCTOR only (§4.2). Result files can be downloaded by DOCTOR and TECHNICIAN.
  - Roster: BUSY can't be set by hand; a status change while the doctor has a CALLED/IN_CONSULT patient → 409; a room must be a CONSULT room and free that day (409); only today's rows can change. A status change emits `roster:changed` + `queue:changed`; a room change emits `roster:changed`.
  - Uploads (§9.5 read for this): 1–5 files of ≤ 10 MB, type from magic bytes. LAB takes PDF/JPG/PNG, RADIOLOGY JPG/PNG (§9.1). Files are checked in memory before they are written; the stored name is a nanoid plus the extension, and `originalName` is kept. Worklist order follows §9.4. `/refer` needs a `note`; `band` is optional. `/order-tests` `notes` → `consult.notes` (or `review.notes`).
  - `/stats/today` checked the scope and returned 501 until Prompt 13 (now built). `/public/rules` came in Prompt 7.

- Prompt 5a answers:
  - StatusChip covers `kind="visit" | "test" | "doctor"`. It has a different shape from band chips: sentence case, 1 px border, a small coloured square. Tones: Waiting/neutral, Called/amber-100, In consult/sky-800 outline, Missed/red-700 on white, Tests pending/amber-50, Reports ready/sky-50, Completed/emerald-50. Tests: Ordered/pending, Completed/done, Cancelled/muted. Doctor: Available/done, Busy/active, Break/pending, Off duty/muted.
  - NEW lane chip is neutral (white, slate-700 text, slate-300 border); REVIEW is sky.
  - Red-flag banner labels from PRD §8.9: "Sent to Emergency (E-1)" and "Not an emergency — keep in OPD". The second opens a reason field, and "Keep in OPD" stays disabled until a reason is entered.
  - Fixed a scaffold bug: `html { font-size: 14px }` made 1 rem = 14 px. `html` is now 16 px, body text is 14 px, and type sizes are in px.
  - The `@theme` scale is reset (`--text-*`, `--radius-*`, `--shadow-*`, `--animate-*`, `--font-weight-*: initial`), so classes like `text-4xl`, `rounded-2xl`, `shadow-lg` and `animate-bounce` don't exist.
  - The red flag is red-600 (white text 4.77:1). All 29 token pairs pass 4.5:1 (checked in the browser).
  - Toast uses Radix Toast from the installed `radix-ui` package with a small module store (no sonner). Errors stay until dismissed.
  - The TV board lays out at 1920×1080 and scales to fit, so a 1366×768 TV shows the same board.
  - `lib/domain.ts` mirrors the server enums; a test reads `server/src/models/enums.ts` to keep them in sync.
  - Fixed a scaffold bug: client `build` ran `tsc -b`, which wrote `.js`/`.d.ts` next to the sources. It is now `tsc -b --noEmit && vite build`. Client tests have their own `tsconfig.test.json` (Node types), kept out of the browser tsconfig.
  - Playwright 1.65 needs Chromium build 1255 (`npx playwright install chromium`, done once on this Mac).

- **§17 additions (Prompt 5b, approved 2026-11-18).** All STAFF/DOCTOR-only; public routes and public socket payloads gain no personal data (regression test in `routes/staffDesk.test.ts`):
  - `GET /queues/:dept`: `called[]` (CALLED visits with `calledAt`, `roomCode`, `roomName`, `doctorName`, `waitMinutes`). Counters gain `called`, `inConsult` and `doctorsAvailable` (roster AVAILABLE).
  - `GET /roster/today`: `currentToken` and `currentStatus` (the doctor's CALLED/IN_CONSULT visit).
  - `GET /visits/search`: each result has `tests[]` (`testKey`, `status`, `locationCode`) and `preferredDoctorName`. COMPLETED/`EXPIRED` visits with `reviewValidUntil` within `followUpLookbackDays` are also returned.
  - `POST /visits/:id/check-in`: returns `{ visit, slip }`. The slip uses the registration shape with `lane: 'REVIEW'`, the review token and estimate, `preferredDoctorName` and `reviewReservedUntil` (one `buildSlip` in `services/registration/slip.ts`).
  - **New `GET /visits/emergency/today`** (STAFF, `registerPatient`): `{ items: [{ visitId, at, patient{name,age,gender}, deptCode, redFlags, staffName }] }`, oldest first. `staffName` comes from the REDIRECT_EMERGENCY audit entry.
- **§17 additions (Prompt 6, approved 2026-11-18).** STAFF/DOCTOR routes only; public routes and socket payloads gain none of them (tested in `routes/doctorView.test.ts`):
  - `GET /roster/today` rows: **`currentVisitId`** (the doctor's CALLED/IN_CONSULT visit) and **`seenToday`**. `seenToday` = today's CALL_NEXT + CALL_SPECIFIC audit entries by that doctor, minus NOT_HERE, minus a patient still CALLED (definition (a): consults started today, so a review counts again).
  - `GET /queues/:dept` rows: **`topReason`** (`triage.reasons[0]`, else null).
  - `POST /visits/:id/order-tests` and `POST /visits/:id/refer` also accept **`chiefComplaint`, `notes`, `advice`** (optional, same limits as complete). They go to `consult` (NEW lane) or `review` (REVIEW lane; appended, dated). Refer's `note` is still the referral note.
  - Review notes/advice (complete, order-tests, refer) are appended under a dated heading; earlier reviews are never overwritten.
- **§17 / §15 additions (Prompt 7, approved 2026-11-18).** No personal data in any of them (allow-list test in `routes/scopes.test.ts`, TV scan in `e2e/public.spec.ts`):
  - Public card: **`publicLane`** (`URGENT_CARE | GENERAL | REPORTS_REVIEW`, the slip mapping), **`maxWaitMinutes`**, **`rejoinUntil`** (MISSED only), **`advice`** (COMPLETED + TREATED only; `review.advice` for the REVIEW lane, else `consult.advice`).
  - `GET /public/tv`: `nextNew` is split into **`nextUrgent`** + **`nextGeneral`** (computed §7.2 order, so a capped Priority/Routine patient stays on top of General), plus top-level **`settings: { maxWaitMinutes, reviewInterleave, ttsOrder }`**.
  - `visit:called` payload: **`roomCode`**.
  - **New `GET /public/rules`** → `{ rules: [{ key, mechanism, en: {title, body}, hi: {title, body} }] }` from Settings; new permission **`viewRules: { PUBLIC: 'all' }`**.
  - §15: the Patient page also joins **`dept:{code}`** (public room), so "ahead" is live.
- **§16 additions (Prompt 8 review, approved 2026-11-19).**
  - **`TestOrder.token: string` (required)** — the visit's token when the test was ordered: `token` at T9, `reviewToken ?? token` at T15. The worklist and `GET /tests/completed-today` return it, so a review check-in (T12, new review token) doesn't relabel earlier orders. The seed sets it on every order (all seeded orders are T9). Tested in `routes/diagnostics.test.ts` and `seed/seed.test.ts`.
- **§17 additions (Prompt 8, approved 2026-11-19).** TECHNICIAN only (`diagnostics` permission):
  - **New `GET /tests/completed-today?category=LAB|RADIOLOGY`** → `{ items: [{ orderId, visitId, token, patient{name,age}, testKey, testName, category, completedAt, completedBy, fileCount, resultNote }] }`. COMPLETED since 00:00 IST, newest first, at most 50. Cancelled orders are not listed (approved). Tested in `routes/diagnostics.test.ts`.
- Prompt 5b answers:
  - Slip lane label: URGENT → "Urgent care", PRIORITY/ROUTINE → "General", review → "Reports review" (§13 F1/F2). Band, symptoms and patient details are never printed. Hospital name "AROGYA District Hospital" (§3).
  - Follow-up is auto-ticked (completed visit in that dept within `followUpLookbackDays`, and the name empty or matching the looked-up patient) until staff toggle it.
  - Gender, department, duration and severity are button radio groups (ChoiceGroup), and the 30 chips are one Tab stop (arrows move, Space toggles). Enter anywhere in the form (the Follow-up checkbox included) = Run triage. Shift+Enter adds a newline in the free text. After triage, focus goes to Confirm (or to the red-flag banner). After Confirm, focus goes to Print.
  - Selected chips and choices are neutral (slate ring + check), not teal; teal stays for primary actions (arogya-ui §2).
  - Editing a triage input after a preview makes the result stale: Confirm is disabled until triage runs again (matches the server's TRIAGE_MISMATCH).
  - Keep in OPD → band defaults to URGENT; a different final band also needs a §8.9 reason. Emergency redirect prints no slip.
  - With `llmStatus` SKIPPED there is no summary and no note; FAILED shows "AI fallback used".
  - JWT in localStorage `arogya.token`. Staff screens use a fixed-English `t` (`useStaffT`) whatever the language toggle says.
  - Department codes in tables are in Plex Sans (in Plex Mono, "O" reads as zero).

- Prompt 6 answers:
  - Chief complaint prefill = the triage `summaryEn` when present. Otherwise "symptoms · duration · severity" plus the free text (the LLM is always SKIPPED until Prompt 9). Editable.
  - Reviews reserved for another doctor stay in the list after mine, with a muted "Reserved for …" line. Call next skips them; Call specific may still take them.
  - The Doctor View is English only (§14.1): `doctor.*` keys in `en.json`, via `useStaffT`.
  - The left pane is a two-line list, not a table: at 1366 px it is about 435 px wide, too narrow for 7 columns.
  - Calls show no success toast, because the right panel switching to CALLED is the feedback. "No patients waiting" and errors are toasts.
  - Result files are fetched with the Bearer header. Previews are data URLs (cached by TanStack Query); Open uses a blob URL in a new tab. No token ever goes in a URL.
  - `visit:changed` / `tests:changed` also invalidate the roster, so the active visit follows the doctor room.

- Prompt 7 answers:
  - TV lane tokens are 44 px, 8 per lane (approved deviation from arogya-ui "≥ 56 px": 3 depts × 3 lanes × 8 do not fit at 1080p otherwise). Now calling stays ≥ 120 px. Layout: a 200 px label column + one column per dept; rows of 88 / 312 px, then three equal lane rows.
  - The patient page has a one-time "Turn on alerts" button (approved). Phones block sound/vibration until a tap, so without a tap we don't try at all (`userActivation`), which also keeps the console clean.
  - The A4 poster is bilingual on one sheet (approved). To be readable from 2 m it prints each rule's **title** at 24 px. The titles were rewritten to stand alone with their numbers ("After 90 minutes, you go to the front"). The footer points to `/rules` for the full text.
  - Tokens on the patient page, TV and slip use Plex Sans with tabular figures. In Plex Mono "O-043" reads as "0-043", and the bundled Plex Mono has no slashed zero.
  - The TV is bilingual everywhere (EN + HI side by side), so it ignores the language toggle. The patient and rules pages follow the toggle (`arogya.lang`).
  - Hindi test names live in `hi.json` (`patient.test.*`); English uses the server's catalogue name.
  - The timeline shows the 8 §11.5 steps. A finished visit marks the steps it never needed as "Not needed". A REVIEW-lane visit has no first-consult times (T12 clears them, §16).
  - The CALLED alert fires on a change into CALLED, including the first load while CALLED.

- Prompt 8 answers:
  - Recently completed shows COMPLETED orders only. Worklist rows show a small band chip next to the token (approved), so the §9.4 order can be explained.
  - The whole worklist is fetched once. Tabs, filter and search work on the client, so the tab counts are always right.
  - Layout: the worklist uses the full content width, with Recently completed and the fusion slot in a row below it. This is not a split pane: at 1366 px a 64/36 split cut off Ordered and Waiting (found in the screenshot review).
  - Upload messages are replaced on every new pick or drop (only the latest batch's problems show). The cancel reason only has to be non-blank, like the server (max 500).
  - Diagnostics strings are English only (`diagnostics.*` via `useStaffT`), like the other staff screens.

- **Approved after the Prompt 5 review (2026-11-18):**
  - Queues: New and Review lanes stack below 1536 px, side by side from 1536 px (approved deviation from §11.2b "two columns").
  - No department suggestion (§8.2 "may suggest"); not planned.
  - Duplicate warning shows only when the name matches the looked-up patient; the server 409 is the backstop.
  - A failed session check that isn't a 401 keeps the token and retries; only a 401 (or Sign out) ends the session.

- Prompt 9 answers (approved 2026-11-19):
  - §8.8 with the LLM OK: "LLM found symptoms not covered" compares against chips ∪ keyword symptoms; "or vice versa" compares only the keyword symptoms from the free text (the LLM reads only the text), so a ticked chip the patient didn't mention keeps HIGH.
  - The LLM may return the 6 §8.5 signal keys in `symptoms`; they are merged into the signals (can complete CARDIAC etc.), never stored as symptoms.
  - Preview token TTL 15 min, a named constant (security, not a §18 tunable). Key = HMAC(`JWT_SECRET`, "arogya-triage-preview-v1").
  - E2E runs with `LLM_MODE=off`; `/api/health` reports `llm`.
  - "Symptom accuracy" = exact set match over §8.3 chip keys (OTHER and signals not scored), with micro F1 alongside.
  - qwen2.5:7b not pulled; the benchmark covers qwen2.5:3b, llama3.2:3b and phi3:mini. The choice had to meet median ≤ 3 s and p95 ≤ 6 s on this Mac.
  - Prompt variant `vocab` (up to 4 romanised phrases per key from `keywords.ts`) chosen with the model; `plain` kept for the benchmark (`PromptOptions`).
- Decisions 2026-11-20 (after the Prompt 9 review re-run):
  - Model choice: LLM red-flag recall first, then **pipeline** symptom exact (what the rules see), then F1, then p95, within median ≤ 3 s / p95 ≤ 6 s. A missed emergency is the costliest error. Pipeline exact is the second key (not LLM exact) so llama · vocab beats llama · plain (70% vs 63.3%; plain was 1 sentence ahead on LLM exact).
  - The summary guard compares against the merged facts (chips ∪ keyword hits ∪ LLM-extracted), keeping the check-only vocabulary.
- **§17 additions (Prompt 9, approved 2026-11-19).** STAFF only:
  - `POST /triage/preview` response: **`previewToken`**, **`previewExpiresAt`** (ISO).
  - `POST /visits` and `POST /visits/emergency` body: **`previewToken`** (required for every `llmStatus` since the Prompt 9 review). New 400 codes `TRIAGE_TOKEN_REQUIRED`, `TRIAGE_EXPIRED`.
  - `GET /api/health`: **`llm: 'ollama' | 'off'`**.

- Prompt 10 answers (approved 2026-11-20, all defaults):
  - Viewer layout: row 1 MRI | PET | Fused; row 2 the blend slider beside a same-size Blend panel under Fused. One zoom/pan state for all four.
  - New MRI/PET after a review (E18) fuses again with the newest pair from READY or FAILED (auto, never while PENDING). Manual re-run only from FAILED.
  - A server start turns stale PENDING into FAILED (the request died with the old process).
  - Metrics on luminance (fused Y vs MRI and PET Y). SSIM = mean of the two; MI = sum of the two (bits, not 0–1); Qabf = Xydeas–Petrović (its ceiling for a perfect copy is ≈ 0.975). `ms` = preprocessing + fusion + recombination, not metrics.
  - pytest is `npm run test:fusion`, separate from `npm test`. Full suite = `npm test` + `npm run test:fusion` + `npm run e2e -w client` (CLAUDE.md).
  - The e2e uses `FUSION_METHOD=average` on the server and `FUSION_MODEL=off` on the service; `global-setup` refuses a server whose `/api/health` `fusionMethod` isn't `average`.
- **New permission keys (Prompt 10, approved 2026-11-20)** in `auth/permissions.ts` (§4.2 matrix + test): **`runFusion`** `{ DOCTOR: 'all', TECHNICIAN: 'all' }` (§17.8 re-run), **`viewFusionImage`** `{ DOCTOR: 'all' }` (any doctor, like result files).
- **§17 additions (Prompt 10, approved 2026-11-20):**
  - `GET /visits/:id`: **`fusionSources`** `{ mri: {orderId, filename, mimeType}, pet: {…} } | null` (from `pickFusionPair`), so the viewer shows exactly the fused pair.
  - `GET /tests/completed-today` items: **`fusionStatus`** (the visit's), for the §11.4 chip.
  - `GET /api/health`: **`fusionMethod: 'model' | 'average'`**.
- **Additions (Prompt 10 review fixes, 2026-11-21):** §16 `Visit.fusion` gains **`runId`** and **`sources`** `{mri, pet}`. `GET /fusion/:visitId/image?run=<runId>` (optional; a replaced run → 404 `FUSION_RUN_REPLACED`). New error codes: upload 400 `IMAGE_TOO_LARGE`; fusion service 400 `IMAGE_TOO_LARGE`, 413 `REQUEST_TOO_LARGE`. The 4096 px limit is a constant on both sides (`MAX_IMAGE_SIDE` / `MAX_SIDE`), like the 10 MB limit, not a Settings value: the Python service can't read Settings.
  - §17.8 error codes: 409 `FUSION_NOT_FAILED`, 409 `NO_FUSION_PAIR`, 404 `FUSION_NOT_READY`.

- Prompt 11 answers (approved 2026-11-21, all defaults):
  - Fusion eval runs in two steps: the fusion venv does the fusing and the metrics, and `eval/.venv` does the statistics, tables and grid. Nothing is installed into the fusion venv.
  - The mask threshold is ≤ 10 of 255 on both sources, with a 0/20 sensitivity check. "Better" for §2.3 = a higher mean over the 20 pairs; p < 0.05 is reported as the stricter reading, with no multiple-comparison correction.
  - The grid uses pairs 25015, 25063, 30066 and 41054 (raw outputs). Committed: CSVs, `tables.md`, `grid.png` and the report. `results/examples/` is gitignored.

- Prompt 14 answers (approved 2026-11-21, all defaults):
  - Consult CV is 0.5. Arrivals stop at 240 min and doctors keep calling until the queue is empty; calls after 16:00 are reported.
  - FIFO is one queue for new and review patients, with no reservation. The review reservation is in the simulation (random preferred doctor, 30 min).
  - "% over 90 min" is over all patients. The overload rates are 40, 55 and 70 per hour.
  - `settings.json` and `golden.ndjson` are committed, so pytest runs without Node. The fixture is NDJSON so Prettier skips it, which avoids touching `.prettierignore`.
  - The cap check counts as a pass only when the worst of the 20 seeds is ≤ 90 min. Confidence-interval lower bounds are clipped at 0 for waits and shares, but not for differences.

- **Prompt 12 answers (2026-11-23):**
  - **Scope:** only the code-built case history. **The LLM summary is Phase 2:** prompt, validation, `CaseSummary` cache and "Out of date", prefetch on call, queue, eval script, Copy to notes, feedback and `summary:changed`.
  - **Built so the Phase 2 layer slots in:**
    - the LLM takes `buildSummaryInput`'s input and cites its refs
    - the response already has `summary`/`stale`
    - the card has a place for the AI parts above Open items
  - EXPIRED visits are included (PRD §8A.4 lists them as excluded; they hold a real consult and tests, and §8A.5 needs "review expired" as an open item). **REVIEW-lane NO_SHOW visits are included too** (approved 2026-11-23, review fixes): NO_SHOW is excluded only for NEW-lane visits, since a review no-show keeps its earlier consult, tests and fusion. PRD §8A.4 now says both. "First visit" = no includable previous visit (a patient with only a no-show sees "First visit").
  - **§17 addition:** `GET /visits/:id/summary` also returns `facts` (the PRD shape is `{ summary, stale, firstVisit }`). **New permission key** `caseSummary` `{ DOCTOR: 'all' }`.
  - A visit's date is its `arrivalAt`, the same as History. A past REVIEW-lane visit therefore shows its review date, and its tests show the day they were ordered (often the day before).

- **Prompt 13 answers (approved 2026-11-23, all defaults + your additions):**
  - After hours: `npm run settings -w server -- opdCloseTime=23:59 registrationCloseTime=23:00` (README "Demo day"); the Demo page warns after `opdCloseTime`. The demo e2e moves the times and puts them back.
  - `POST /demo/preload` (new). Preload and arrivals both follow the dept mix; a dept may be 0%.
  - Bots call only simulated patients (`callNext(ctx, { simulatedOnly })`, same §7.5 choice on filtered lanes); humans call anyone. A real patient waits for a human doctor.
  - Stat definitions as in `services/stats/compute.ts` (registered excludes referral copies; seen = calls − not here − still CALLED; waits = first call per visit and lane; capped includes patients still waiting; fallback = FAILED ÷ (OK + FAILED)). Simulated data counts.
  - Reset counters: back to the highest real token today (removed if none); today's `newSinceReview` → 0.
  - Bot numbers are named constants in `services/demo/config.ts` (call → start 3–8 s, consult 30–90 s, 10% tests, 5% not here, technician 60–120 s, check-in 30–60 s, 15% returning). Tests by dept: M CBC + Sugar, O X-ray, N MRI + PET (CT without the dataset). Bot staff/technician act as `demo-staff@` / `demo-tech@` users (random password; "Demo bot (staff desk)" in the audit); bot doctors act as the doctor's own user.
  - Bot staff decisions: red flag on a red-flag complaint → Emergency; a red flag the complaint doesn't support → kept in OPD with a reason (RED_FLAG_OVERRIDDEN); LOW confidence → the complaint's band with "Nurse check (simulated)"; else the suggested band.
  - Demo config lives in memory (a restart = stopped). The Demo page polls status every 2 s (no new §15 event).
- **§16 / §17 additions (Prompt 13, approved 2026-11-23):**
  - §16: **`isSimulated`** on Patient, TestOrder and AuditLog (Visit and CaseSummary had it). `audit()` marks an entry simulated when its visit is. Real and simulated patients never match each other in registration; the phone lookup ignores simulated ones.
  - CALL_NEXT / CALL_SPECIFIC audit `details` gain **`band`** and **`waitMinutes`**.
  - `GET /audit` items gain **`actorName`, `token`** (the review token for review actions), **`deptCode`, `isSimulated`**.
  - `GET /stats/today` payload (shape in `services/stats/load.ts`); without `dept` it adds `byDept`.
  - **`POST /demo/preload`** (new, 202). `POST /demo/start` and `/demo/preload` take the §19.2 controls (zod `demoConfigSchema`). `GET /demo/status` → running, config, defaults, preload progress, activity, errors, simulated counts by status, doctors with `driver`, `datasetPairs`, `afterClose`. `POST /demo/reset` → `{ deleted, status }`.

- **§16 additions (Prompt 13 review, approved 2026-11-24):**
  - **`Visit.consults: [{ lane, startAt, endAt, doctorId }]`**, one per ended consult, never cleared (finding 1).
  - **`Visit.reviewDate`** (IST check-in date, set at T12): the day the review token was issued. You approved it instead of the asked-for `(date, reviewToken)` index, which would have refused two same-day registrations checked in on different days (both NR-001) and still let two NR-001 through on one check-in day. Reset reads review tokens by `reviewDate` (was `arrivalAt`).
  - Indexes: unique partial `(date, token)` where token exists; unique partial `(reviewDate, reviewToken)` where both exist; `(deptCode, consults.endAt)`.
  - Every audit entry about a visit has `details.lane` and `details.token` (finding 2).

- **Prompt 16 answers (approved 2026-11-26, all defaults):**
  - Doctor-labelled §2.3 targets stay PARTIAL. §28 Q5 stays open.
  - Age/gender swaps are checked on the rules pipeline.
  - Overload: §7.2 kept as built and recorded in PRD §29.
  - Fusion PASS is noted "with the mask (chosen after the raw scores), raw also reported".
  - AC20 "by ear" and AC1 printing count as PASS on test evidence and are left to the rehearsal.
  - Evals were run where Ollama and the datasets were available.
  - An e2e spec that fails once and then passes is recorded as a flake (none happened).
- **Wayfinding → Phase 2 (approved 2026-11-26):** no floor map or AR in v0.1. The patient page shows each destination as text (location name + floor, EN/HI); a 2D floor map and AR wayfinding (Unity prototype from the mid-sem review) are Phase 2. PRD §11.5, §26, §27, §28 Q2 updated; BUILD_PLAN Prompt 15 dropped.

## Known issues
- npm 11 `allowScripts` warns about esbuild/fsevents install scripts; harmless (esbuild binary ships via `@esbuild/darwin-arm64`). Dev server and build work.
- Default `python3` is 3.13; fusion-service uses `/opt/homebrew/bin/python3.11` (already installed).
- SwinFusion repo has no licence (academic use + citation only); AANLIB images are educational use, cite the atlas.
- Triage has no negation handling ("no chest pain" still matches CHEST_PAIN). Accepted: a false red flag is caught at staff confirmation. Past tense isn't handled either ("behosh ho gaye the" still raises UNCONSCIOUS), so Gurpreet's seeded text was reworded to "ghar par ek baar daura jaisa pada tha, ab hosh mein hain".
- A refer rolled back after losing the transition has already used a token in the target dept, so that dept's token sequence skips a number (rare: only on a concurrent action on the same visit).
- Room `mapX/mapY` are placeholder grid values (Phase 2 floor map; unused in v0.1).
- The registration race rollback runs after `queue:changed` was emitted and a token was used (rare double-submit only).
- `npm audit` reports 5 high/moderate issues in the typescript-eslint dev tooling (minimatch). Dev-only, not from the new packages.
- The server now needs local Mongo running (`brew services start mongodb-community`).
- AppShell targets ≥ 1366 px. Below 768 px the nav collapses to icons (no overflow), but staff screens aren't designed for phones.
- Table headers use weight 500, but Devanagari 500 isn't loaded (staff screens are English only).
- If an upload commits just before T13 cancels the orders, that order stays COMPLETED on the expired visit (narrow race, harmless).
- The client duplicate check uses `activeVisitsToday`, which only covers visits dated today. A same-dept REVIEW visit checked in from an earlier date is still blocked, but only by the server's 409 on Confirm (the message is the same).
- Playwright full-page screenshots show the fixed sidebar cut off at 768 px (a capture artifact); the real page is fine.
- Toasts (top-right, 5 s) are capped at 2 (Prompt 7), but 2 can still briefly cover the right end of the patient header.
- Seeded review notes have no dated heading (only new reviews get one).
- The seed has no visits dated today, so a manual test starts with empty queues. Register patients from the Staff Desk first.
- The TV clock correction has 1 s precision (the Date header); a gap under 1 s is ignored.
- The Doctor View needs the doctor on today's roster; otherwise it shows "You are not on today's roster" and no queue.
- Voice announcements were checked through the spoken text (unit tests) and the queue, not by ear. Which hi-IN voice exists depends on the machine (macOS Chrome: "Lekha"); without one, Chrome reads the Hindi line with the default voice.
- Local mongod (Homebrew service) runs with a 256 open-file soft limit. It crashed once ("Too many open files") during repeated e2e reseeds and brew restarted it. Raising the limit is a machine setting (launchd `maxfiles`), not changed.
- iOS Safari has no Vibration API: the alert beeps only. Phone browsers may still throttle a page in the background, so the patient has to keep the page open (the help text says so).
- LAN demo: the first time `npm run dev` listens on the Wi-Fi, macOS may ask to allow incoming connections for node. Allow it, or phones can't reach :5173. Hospital or college Wi-Fi with client isolation will block phone → Mac traffic (use a phone hotspot).
- Diagnostics uploads have no progress bar (≤ 10 MB on the LAN is quick).
- **§2.3 fusion criterion is met only with background masking** (Prompt 11). Raw, as the live service scores, SwinFusion wins EN and Qabf but loses SSIM and MI on all 20 pairs; its grey background costs SSIM. The mask was chosen after seeing the raw scores (the report says so). MI is lower inside the brain too. The live service now applies the mask, so its metrics are the masked ones; the panel should see both scorings.
- Max selection exists only in the evaluation (`eval/fusion_eval/fusion_eval.py`); the live service offers model and average only.
- The fusion service runs one inference at a time; a burst of pairs queues (≈ 2 s each on MPS), well inside the 60 s timeout for a demo.
- "Fusion started" names the token only when today's radiology list already has the visit (it normally does: the MRI row). Otherwise the toast has no token.
- The fusion viewer's drag-to-pan is mouse/touch only; keyboard users have the zoom buttons and Reset (no arrow-key pan).
- A doctor who keeps the page open through a server restart sees FAILED (stale PENDING) and can re-run.
- The upload check lets through an image whose header it can't read (the old test fixtures are such files); only the browser shows it, and the fusion service refuses it (UNREADABLE_IMAGE).
- The fused PNG keeps one file name per visit. A `?run=` request that passed the check just as a newer run replaced the file could get the newer image under the old key (very narrow; the next visit refetch corrects it).
- Seeded Kamla Devi's Blood Sugar order (16 Nov) is on the worklist as "3 d 9 h", because her visit is still TESTS_PENDING.
- A success toast after Mark completed briefly covers the right end of the filter row (top-right toasts, 5 s).
- The LLM can invent details: false red flags (llama3.2:3b 7 in 30, e.g. POISONING / SELF_HARM on a snake bite), CHEST_PAIN for "sir dard" (qwen). Red flags only raise urgency and staff confirm every one (§8.9).
- The summary guard checks that the summary agrees with the merged facts, not that the patient said each thing. A summary that repeats an invention the LLM also extracted passes ("possible poisoning" on a snake bite). Those inventions show in the triage card's symptoms and red flags.
- **Invented durations are not caught** by the summary guard ("for 35 days" for "saat mahine ki pregnant", "for 1 day" for "subah se").
- llama3.2:3b is weak on Hinglish symptoms itself (30%; qwen2.5:3b 80%); the keywords bring the pipeline to 70%.
- LLM latency depends on the Mac's state: with macOS media analysis running (~200% CPU, 5 GB swap) the same models took 4.6–6.9 s median, and the 6 s timeout would fall back to rules often. Close heavy apps before a demo.
- The keyword lists miss some phrasings the LLM catches: "seene mein bahut tez dard" (words between), "a snake bit", "fits right now", "knees hurting". Not changed in Prompt 9.
- The 30 benchmark sentences are still author-written, not doctor-labelled, and the models and prompt variants were compared on the same set (§25.2 doctor validation still to do; the §25.3 age/gender swaps are done on the rules pipeline, Prompt 16).
- `warmUpKeywords` is tested only on the warm path; the cold cost (~0.7 s) was measured by hand and in the benchmark.

- **Overload: the 90-min cap overrides urgency** (Prompt 14 simulation). With 2–3× more patients than doctors can see, everyone in the backlog is capped, and §7.2 puts capped patients ahead of new Urgent ones, so urgent waits match FIFO (2 doctors at 55/70 per hour). Up to ρ 1.05 this never happens. **Decided (2026-11-26, Prompt 16):** kept as §7.2 specifies for v0.1; recorded as a risk in PRD §29 (keeping URGENT ahead of capped patients is a Phase 2 option).
- The queue simulation leaves out rejoins (§7.4), referrals (§7.6), breaks (§7.8), call specific, walking time and the morning arrival peak; arrivals are synthetic Poisson. Listed in `eval/queue_sim/REPORT.md`.

- **AI case summary is not built (moved to Phase 2, Prompt 12 scope change).** Still open from §8A: the LLM summary, citation and dose checks, cache and "Out of date", prefetch, queue and timeout, the AI ACs, the §8A.11 evaluation, and deleting summaries on demo reset. PRD §8A now marks these *(Phase 2)*. **Phase 2 hooks already in the code, unused in v0.1:** the `CaseSummary` model, the AuditLog actions `SUMMARY_GENERATED` / `SUMMARY_COPIED_TO_NOTES`, and the Settings `summaryEnabled`, `summaryPrefetchOnCall`, `summaryTimeoutMs`, `summaryMaxConcurrent`; the response's `summary`/`stale` fields and `inputHash`.
- Case history chips only work for visits in the History list (newest 20 of any status). With ≤ `summaryMaxVisits` (10) included visits this only fails if more than 10 newer no-show/day-end visits sit in between; the chip is then disabled.
- **Demo mode (Prompt 13):**
  - Bots never call real patients, so a real patient in a dept with no human doctor waits until someone opens that Doctor View. Use a 0% dept for live patients.
  - Demo config is in memory: a server restart stops the demo (simulated data stays until Reset).
  - The 30 s human grace period means a doctor whose Doctor View just closed stays "Human" for 30 s.
  - Bot doctors write the same short notes; LLM summaries of simulated complaints come from the real LLM when "Use real triage" is on.
  - Preload registers patients with the clock set to their arrival time, so their audit entries and slips carry those times. Preloading before 01:40 IST would date some arrivals the day before (not handled).
  - With "Use real triage" on, LLM false red flags (known llama3.2:3b issue) are kept in OPD by the bot desk with "Simulated: not an emergency on review", so they show as RED_FLAG_OVERRIDDEN in the audit.
  - Live session round 2: one ~20 s stall of the server process (no Ollama traffic, the 6 s LLM timer fired ~12 s late) on the 8 GB Mac with swap nearly full. Two triages fell back to rules as designed. Close other apps before a demo (see the Prompt 9 latency note); measure event-loop lag next time if it repeats.
  - `datasets/` is gitignored: without the AANLIB pairs, bot neurologists order CT instead of MRI + PET (the Demo page says so).
  - Running the e2e reseeds the dev database (as before); the demo spec and the soak script leave no simulated data behind.
  - Reset frees every BUSY doctor with no CALLED/IN_CONSULT visit. A doctor whose *Call next* has locked the roster (BUSY) but not yet claimed a patient at that instant is set AVAILABLE and then gets the patient, so the roster shows AVAILABLE until that consult ends. A second call is still refused (one patient per doctor). Very narrow; not handled.
  - A token skipped by `withFreshToken` (duplicate after a Reset race) leaves a gap in that day's sequence, like the refer-rollback gap.
  - Stats "seen" and waits use today's audit entries, so entries deleted by Reset drop out of the numbers (intended: simulated activity disappears).

## Not fixed (v0.1)
- **§2.3 doctor-labelled targets** (100% of doctor-labelled red flags, ≥ 75% band agreement). These need a doctor to label the 30 cases (§25.2, PRD §28 Q5). The benchmark CSVs already hold each case's `pipeline_band` and red flags; red flags are scored against `cases.json`, while band agreement needs the doctor's band added per case. Author-labelled results: pipeline red-flag recall 12/12.
- **§25.5 30-minute demo-mode run.** Recorded soak rounds were 10 min (full) and 5 min (Medicine at 0%). `demo:soak` was not re-run in the sweep: it was 00:2x IST, and a Preload before 01:40 IST dates arrivals to the previous day. Run `npm run demo:soak -w server -- --round full --minutes 30` at the rehearsal.
- **Rehearsal-only checks:** AC20 voice by ear (Hindi voice depends on the machine); AC1 printing on a real 80 mm printer and scanning the slip's QR with a phone (the e2e checks the QR's encoded value).
- **Overload ordering** (capped ahead of Urgent at 2–3× load): kept by decision, PRD §29.

## Next step
- **Next step: doctor validation on 26 Nov.** The doctor labels the 30 triage cases with a band and red flags (§25.2). Add them to `cases.json`, run `npm run bench:triage`, and compare with `pipeline_band`: band agreement, confusion matrix, red-flag sensitivity (closes the §2.3 PARTIALs and §28 Q5).
- Then the 30-min `demo:soak` and the §6.4 story rehearsal ×3 (voice by ear, print and scan a slip), and the report/slides with these results only (fusion: raw and masked).

## Review: Hindi drafts (Prompt 7) — approved 2026-11-18 (with the पर्ची काउंटर change)
Source: `client/src/i18n/hi.json` (`patient.*`, `tv.*`, `rules.*`) and `server/src/services/public/rules.ts`.
- Patient page: आपकी विज़िट · आपका टोकन · विभाग · कतार · आपसे पहले कोई नहीं / आपसे पहले 1 व्यक्ति / आपसे पहले {n} लोग · अनुमानित प्रतीक्षा · {low}–{high} मिनट · वादा: {n} मिनट से ज़्यादा इंतज़ार होने पर आपको सबसे पहले बुलाया जाएगा। · आपकी बारी आने वाली है। कृपया प्रतीक्षा कक्ष के पास रहें।
- CALLED: अभी {room} में जाएँ · आपका टोकन {token} बुलाया गया है। · अभी अपने डॉक्टर के कमरे में जाएँ
- In consult: डॉक्टर के साथ · {room} में {doctor} के साथ
- Missed: आपकी बारी छूट गई · फिर से जुड़ने के लिए {mm:ss} के अंदर पंजीकरण (पर्ची) काउंटर पर जाएँ। · फिर से जुड़ने का समय निकल गया। कृपया पंजीकरण (पर्ची) काउंटर पर पूछें।
- Tests: जाँचें लिखी गई हैं · नीचे दी गई हर जगह पर जाएँ। रिपोर्ट तैयार होने पर यह पेज अपने-आप बदल जाएगा। · बाकी / हो गई / रद्द · भूतल / पहली मंज़िल · test names: सीबीसी (पूर्ण रक्त गणना), ब्लड शुगर, किडनी फ़ंक्शन टेस्ट, लिवर फ़ंक्शन टेस्ट, पेशाब की जाँच, एक्स-रे, सीटी स्कैन, एमआरआई (दिमाग), पीईटी (दिमाग)
- Reports ready: सारी रिपोर्ट तैयार हैं · रिपोर्ट दिखाने के लिए पंजीकरण (पर्ची) काउंटर पर चेक-इन करें। {date} तक मान्य।
- Closed: विज़िट बंद · आपकी विज़िट पूरी हुई · सलाह · आपको दूसरे विभाग में भेजा गया है। कृपया पंजीकरण (पर्ची) काउंटर पर पूछें। · कृपया आपातकालीन विभाग (E-1) जाएँ। · बुलाए जाने के बाद आप वापस नहीं आए, इसलिए यह विज़िट बंद कर दी गई है। कृपया पंजीकरण (पर्ची) काउंटर पर पूछें। · रिपोर्ट दिखाने का समय निकल गया, इसलिए यह विज़िट बंद कर दी गई है। कृपया पंजीकरण (पर्ची) काउंटर पर फिर से पंजीकरण कराएँ। · आपकी बारी आने से पहले ओपीडी बंद हो गई। कृपया अगले कार्य दिवस पर फिर आएँ।
- Referral, alerts, states: आपको {dept} में भेजा गया है। यह आपका नया टोकन है। · अलर्ट चालू करें · बुलाए जाने पर आपका फ़ोन बीप करेगा और वाइब्रेट होगा। यह पेज खुला रखें। · अलर्ट चालू हैं। यह पेज खुला रखें। · फिर से जुड़ रहे हैं… आपकी स्थिति पुरानी हो सकती है। · आपकी स्थिति लोड हो रही है · आपकी स्थिति लोड नहीं हो सकी। फिर से कोशिश कर रहे हैं… · यह लिंक सही नहीं है। कृपया पंजीकरण (पर्ची) काउंटर पर पूछें।
- Timeline: अब तक की विज़िट · पंजीकरण · प्रतीक्षा · बुलाया गया · डॉक्टर से परामर्श · जाँचें · रिपोर्ट तैयार · रिपोर्ट दिखाना · पूरा · हो गया / अभी / आगे / ज़रूरत नहीं · कतार के नियम
- TV: ओपीडी · अभी बुलाया जा रहा है · कमरा {n} · अभी तक किसी को नहीं बुलाया · कोई इंतज़ार में नहीं · डॉक्टर ब्रेक पर हैं — आपकी जगह सुरक्षित है। · आवाज़ चालू करें · आवाज़ चालू / आवाज़ बंद · फिर से जुड़ रहे हैं… · बोर्ड लोड हो रहा है · बोर्ड लोड नहीं हो सका। फिर से कोशिश कर रहे हैं…
- TV ticker: किसी को अंतहीन इंतज़ार नहीं: {n} मिनट से ज़्यादा इंतज़ार होने पर आपको सबसे पहले बुलाया जाएगा। · हर {n} नए मरीज़ों के बाद 1 रिपोर्ट दिखाने वाले मरीज़ की बारी। · तत्काल मामलों की पुष्टि हमारे कर्मचारी करते हैं।
- Voice: "टोकन एम शून्य चार तीन, कृपया कमरा एक सौ दो में जाएँ।" Letter names ए बी सी डी ई एफ़ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी डब्ल्यू एक्स वाई ज़ेड; numbers 1–99 table in `lib/speech.ts`.
- Rules page: कतार के नियम · अगला मरीज़ कैसे चुना जाता है। ये नियम सब पर एक जैसे लागू होते हैं। · पोस्टर प्रिंट करें · नियम लोड हो रहे हैं · नियम लोड नहीं हो सके। फिर से कोशिश कर रहे हैं… · कतार में अपनी जगह देखें: अपनी पर्ची का QR कोड स्कैन करें। · हर नियम पूरा, अपने फ़ोन पर: {url}
- Rules (title — body), numbers from Settings:
  1. तीन कतारें: तत्काल देखभाल, सामान्य, रिपोर्ट दिखाना — ये सबको दिखती हैं। आपकी पर्ची पर आपकी कतार लिखी है।
  2. तत्काल देखभाल के हर मरीज़ की पुष्टि हमारे कर्मचारी करते हैं — फ़ैसला पंजीकरण (पर्ची) काउंटर पर एक व्यक्ति करता है। कंप्यूटर केवल सुझाव देता है।
  3. 90 मिनट के बाद आप सबसे आगे — किसी को अंतहीन इंतज़ार नहीं। 90 मिनट से ज़्यादा इंतज़ार होने पर आपको सबसे पहले बुलाया जाएगा।
  4. इंतज़ार का समय हमेशा गिना जाता है — सामान्य कतार में आपकी जगह इस पर निर्भर है कि आपका मामला कितना ज़रूरी है और आप कितनी देर से इंतज़ार कर रहे हैं। जितना ज़्यादा इंतज़ार, उतना आगे।
  5. हर 3 नए मरीज़ों के बाद 1 रिपोर्ट दिखाने वाला मरीज़ — जाँच की रिपोर्ट लेकर लौटे मरीज़ नए मरीज़ों के पीछे इंतज़ार में नहीं रहते।
  6. बारी छूट गई? 30 मिनट के अंदर फिर से जुड़ें — पंजीकरण (पर्ची) काउंटर पर आएँ, आपको कतार में आगे की ओर फिर से जगह मिलेगी। ऐसा एक बार किया जा सकता है।
  7. रिपोर्ट दिखाना 7 दिन तक मान्य है — इससे पहले पंजीकरण (पर्ची) काउंटर पर चेक-इन करें। आख़िरी तारीख़ आपके फ़ोन वाले पेज पर दिखती है।
  8. अपनी जगह फ़ोन पर लाइव देखें — अपनी पर्ची का QR कोड स्कैन करें और देखें कि आपसे पहले कितने लोग हैं और लगभग कितना इंतज़ार है।
  9. स्क्रीन पर केवल टोकन और कमरा, कभी नाम नहीं — आपका नाम, लक्षण या स्वास्थ्य जानकारी सार्वजनिक स्क्रीन पर कभी नहीं दिखती।
  10. हर बदलाव कारण के साथ दर्ज होता है — मरीज़ की प्राथमिकता में हर बदलाव, हर अपवाद और बारी से पहले बुलाने का लिखित कारण देना होता है।

## Review: Hindi drafts (Prompt 5b) — approved 2026-11-18
Slip and hospital strings in `client/src/i18n/hi.json` (reviewed and approved):
- Hospital: आरोग्य ज़िला अस्पताल
- Lane labels: तत्काल देखभाल (Urgent care) · सामान्य (General) · रिपोर्ट दिखाना (Reports review)
- Estimates: अगली बारी आपकी है (you are next) · अभी कोई डॉक्टर उपलब्ध नहीं (paused) · {{low}}–{{high}} मिनट
- Slip line: "टोकन {token} · {dept} · {lane} · प्रतीक्षा: {estimate}। अपने कमरे का नंबर टीवी स्क्रीन पर देखें। {minutes} मिनट से ज़्यादा इंतज़ार होने पर आपको सबसे पहले बुलाया जाएगा।"
- Chip labels now also live in `hi.json` (same text as the Prompt 3 list below, sync-tested against `chips.ts`).

## Review: triage drafts (Prompt 3)
Please review. The Hindi chip labels and every phrase not printed in PRD §8.5 are drafts (source: `server/src/services/triage/chips.ts`, `keywords.ts`). Romanised tokens also match their common spellings: mein/me/mai/main, nahi/nahin/nhi, saans/sans/saas/swas, pe/par, sir/sar, dard/darad, seene/sine, kamzori/kamjori, haath/hath. Devanagari is matched without nukta and with chandrabindu folded to anusvara (so ज़हर = जहर, साँस = सांस).
- Hindi chip labels: FEVER बुखार · COUGH खाँसी · COLD_SORE_THROAT जुकाम/गले में खराश · CHEST_PAIN सीने में दर्द · BREATHLESSNESS साँस फूलना · HEADACHE सिरदर्द · DIZZINESS चक्कर आना · FAINTING बेहोशी/गश आना · SEIZURE दौरा/मिर्गी · WEAKNESS_ONE_SIDE एक तरफ़ कमज़ोरी · SLURRED_SPEECH बोलने में लड़खड़ाहट/मुँह टेढ़ा · NUMBNESS सुन्नपन/झुनझुनी · STOMACH_PAIN पेट दर्द · VOMITING उल्टी · DIARRHOEA दस्त · INJURY_FALL चोट/गिरना · HEAD_INJURY सिर में चोट · JOINT_PAIN जोड़ों में दर्द · BACK_PAIN कमर दर्द · SWELLING सूजन · SUSPECTED_FRACTURE हड्डी टूटने का शक · BLEEDING खून बहना · BURN जलना · SKIN_RASH त्वचा पर दाने/चकत्ते · URINARY पेशाब की समस्या · PREGNANCY गर्भावस्था संबंधी · POISONING ज़हर · ANIMAL_BITE जानवर/साँप का काटना · SELF_HARM खुद को नुकसान पहुँचाने के विचार · OTHER अन्य
- Symptom keywords (chip ← phrases; `*` = any ending):
  - FEVER: fever*, temperature, bukhar, bukhaar, bukar, taap, बुखार, ताप
  - COUGH: cough*, khansi, khaansi, khasi, खांसी
  - COLD_SORE_THROAT: cold, sore throat, throat pain, runny nose, zukam, jukam, zukaam, nazla, gala kharab, gale mein kharash, gale mein dard, जुकाम, नजला, गले में खराश, गले में दर्द
  - CHEST_PAIN: chest pain, pain in chest, pain in my chest, pain in the chest, chest tightness, chhati mein dard, chati mein dard, chhaati mein dard, seene mein dard, sine mein dard, seena dard, dil mein dard, सीने में दर्द, छाती में दर्द, दिल में दर्द
  - BREATHLESSNESS: breathless*, shortness of breath, short of breath, difficulty breathing, difficulty in breathing, breathing difficulty, breathing problem, saans phool*, saans lene mein dikkat, saans lene mein takleef, saans lene mein pareshani, saans ki takleef, saans ki dikkat, dam phool*, सांस फूल*, सांस लेने में दिक्कत, सांस लेने में तकलीफ, सांस की तकलीफ, दम फूल*
  - HEADACHE: headache*, head pain, sir dard, sar dard, sirdard, sir mein dard, sar mein dard, सिरदर्द, सिर दर्द, सिर में दर्द
  - DIZZINESS: dizz*, giddiness, giddy, vertigo, chakkar, chakar, चक्कर
  - FAINTING: faint*, passed out, blacked out, gash aa*, chakkar kha kar gir*, chakkar khakar gir*, chakkar aake gir*, chakkar aa kar gir*, गश, चक्कर खाकर गिर*, चक्कर आकर गिर*
  - SEIZURE: seizure*, fits, convuls*, epilep*, daura, daure, mirgi, mirgee, jhatke, jhatka, दौरा, दौरे, मिर्गी, झटके
  - WEAKNESS_ONE_SIDE: weakness on one side, one side weak*, one sided weakness, left side weakness, right side weakness, paralys*, lakwa, lakhwa, laqwa, ek taraf kamzori, ek side kamzori, लकवा, एक तरफ कमजोरी
  - SLURRED_SPEECH: slurred speech, slurring, face droop*, drooping face, face deviat*, muh tedha, munh tedha, muh tedhi, zuban ladkhada*, jaban ladkhada*, bolne mein dikkat, मुंह टेढा, जबान लडखडा*, बोलने में दिक्कत
  - NUMBNESS: numb*, tingling, pins and needles, sunn, sunnpan, jhunjhuni, jhunjhunahat, सुन्न*, झुनझुनी
  - STOMACH_PAIN: stomach pain, stomach ache, stomachache, abdominal pain, abdomen pain, tummy pain, pet dard, pet mein dard, पेट दर्द, पेट में दर्द
  - VOMITING: vomit*, throwing up, ulti, ultee, ultiyan, उल्टी, उलटी
  - DIARRHOEA: diarrh*, loose motion*, loose stools, dast, daste, दस्त
  - INJURY_FALL: injur*, fell, fall, fallen, accident, chot, chot lag*, gir gaya, gir gayi, gir gaye, gir pada, gir padi, चोट, गिर गया, गिर गई, गिर गए, गिर पड*, दुर्घटना
  - HEAD_INJURY: head injury, injury to head, injury on head, hit my head, hit his head, hit her head, sir pe chot, sir mein chot, sar pe chot, sar mein chot, sir phat*, सिर पे चोट, सिर में चोट
  - JOINT_PAIN: joint pain, joints pain, pain in joints, knee pain, arthritis, jodon mein dard, jodo mein dard, ghutne mein dard, ghutno mein dard, जोडों में दर्द, घुटने में दर्द, घुटनों में दर्द
  - BACK_PAIN: back pain, backache, lower back, kamar dard, kamar mein dard, peeth dard, peeth mein dard, कमर दर्द, कमर में दर्द, पीठ दर्द, पीठ में दर्द
  - SWELLING: swell*, swollen, sujan, soojan, sooja, suja, सूजन
  - SUSPECTED_FRACTURE: fractur*, broken bone, bone broken, haddi tut*, haddi toot*, हड्डी टूट*
  - BLEEDING: bleed*, blood loss, blood coming, khoon beh*, khoon aa*, khoon nikal*, खून बह*, खून आ*, खून निकल*, रक्तस्राव
  - BURN: burn, burns, burnt, burned, jal gaya, jal gayi, jal gaye, jala, jhulas*, जल गया, जल गई, जल गए, जला, झुलस*
  - SKIN_RASH: rash*, itch*, hives, daane, dane, chakatte, khujli, दाने, चकत्ते, खुजली
  - URINARY: urin*, peshab, peshaab, pishab, पेशाब, मूत्र
  - PREGNANCY: pregnan*, expecting a baby, garbhvati, garbhavati, pet se, गर्भवती, गर्भ, गर्भावस्था
  - POISONING: poison*, pesticide, zeher, zehar, zahar, jahar, keetnashak, जहर, विष, कीटनाशक
  - ANIMAL_BITE: snake bite, snakebite, dog bite, dog bit, animal bite, bitten, bit by, saanp, saap, sanp, kutte ne kata, kutte ne kaata, kutta kaat*, bandar ne kata, सांप, कुत्ते ने काटा, काट लिया
  - SELF_HARM: suicid*, kill myself, end my life, self harm, hurt myself, want to die, khudkushi, khud kushi, aatmahatya, atmahatya, marna chahta, marna chahti, jaan dena, आत्महत्या, खुदकुशी, मरना चाहता, मरना चाहती
- Signal keywords:
  - SWEATING: sweat*, pasina, paseena, pasine, पसीना, पसीने
  - LEFT_ARM_PAIN: left arm pain, pain in left arm, pain in the left arm, pain in my left arm, baayen haath mein dard, bayen haath mein dard, baaye haath mein dard, baayein haath mein dard, left haath mein dard, बाएं हाथ में दर्द, बाएं बाजू में दर्द
  - JAW_PAIN: jaw pain, pain in jaw, pain in the jaw, jabde mein dard, jabda dard, जबडे में दर्द
  - ONGOING: abhi, abhi bhi, ongoing, still, continuous, not stopping, won't stop, ruk nahi raha, ruk nahi rahi, ruk nahi rahe, band nahi ho raha, अभी, रुक नहीं रहा, रुक नहीं रही, रुक नहीं रहे
  - WEAKNESS: weak*, kamzori, kamjori, kamzor, कमजोरी, कमजोर, chakkar aur kamzori
  - SEVERE_PAIN: severe pain, very painful, unbearable pain, tez dard, bahut dard, bahut tez dard, तेज दर्द, बहुत दर्द
- Direct red-flag phrases:
  - RESPIRATORY: can't breathe, cant breathe, cannot breathe, can not breathe, unable to breathe, not able to breathe, saans nahi aa rahi, saans nahi aa raha, saans nahi le pa*, सांस नहीं
  - UNCONSCIOUS: unconscious*, not responding, unresponsive, behosh*, hosh nahi, बेहोश*, होश नहीं
  - SEVERE_BLEEDING: heavy bleeding, bleeding heavily, bleeding a lot, bleeding won't stop, bleeding not stopping, lot of blood, khoon band nahi, khoon nahi ruk*, bahut khoon, खून बंद नहीं, खून नहीं रुक*, बहुत खून
