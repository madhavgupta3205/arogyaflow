# Progress

## Done
- **Prompt 0 — scaffold (2026-11-15):** npm-workspaces monorepo per PRD §23.2. `server/` (Express 5 + Socket.IO + TS, Vitest), `client/` (Vite 8 + React 19 + TS, Tailwind v4, shadcn/ui Button, IBM Plex fonts, arogya-ui tokens in `client/src/index.css`). Root `npm run dev` runs both; Vite proxies `/api` and `/socket.io` to :4000. Empty `fusion-service/`, `eval/{queue_sim,triage_eval,fusion_eval}`, `datasets/`, `uploads/` (last two gitignored). Only endpoint: `GET /api/health`.

- **Fusion spike (2026-11-15, PRD §10):** SwinFusion PET-MRI weights run on Mac MPS (~1.7 s/pair, CPU ~2.0 s); 20 Harvard MRI-PET pairs in `datasets/fusion/`; one pair fused with model + averaging baseline (`fusion-service/spike/outputs/`). Details: `fusion-service/SPIKE_NOTES.md`.

- **Prompt 1 — data, seed, auth, settings (2026-11-16):** All §16 models + CaseSummary and the 2 extra AuditLog actions (§8A.12) in `server/src/models/`. Settings doc (`_id: 'global'`) with §18 + §8A.12 defaults via `getSettings()`. `npm run seed -w server` drops the DB and seeds 3 depts, 13 rooms, 6 doctors, 9 users (demo1234), today's roster, 15 returning + 3 story patients (41 visits, 12 test orders). JWT login + `/auth/me` (§17.1), §4.2 matrix in `auth/permissions.ts` with `requirePermission()` middleware. `ensureTodayRoster()` also runs on server start (§5.4). 90 Vitest tests (in-memory Mongo).

- **Prompt 2 — visit state machine + queue engine (2026-11-16):** `services/visits` has the §6.3 table (`stateMachine.ts`; T16 split per E24) and one function per transition (T1–T16). Each one checks the from-state, updates with a conditional `findOneAndUpdate`, and writes the audit entry and §15 events. `services/queue` holds the pure functions (`computeNewLaneOrder`, rejoin insertion, `callableReviews`, `chooseNext`, `estimateWait`), the Visit queries (no stored lists) and the atomic `claimWaitingVisit`. *Call next* locks the doctor (roster AVAILABLE→BUSY) before claiming, and retries if another doctor wins the claim. `socket/events.ts` has the typed §15 events behind a swappable sink (no-op until Prompt 4). 184 tests (94 new), covering §7 rules and §21 E3–E9, E13–E20, E24.

## Decisions
- TypeScript pinned to `~6.0.3`: typescript-eslint 8 doesn't support TS 7 yet.
- shadcn uses the unified `radix-ui` package (current shadcn default). Button tweaked to the skill: weight 600, no shadow on outline.
- Vitest only in server for now (PRD §23.1 also lists client; add when there's client logic).
- **Fusion model confirmed (2026-11-16): SwinFusion** with its pretrained PET-MRI weights (resolves PRD §10.2 "TBD after spike"). Python 3.11 venv at `fusion-service/.venv`. Only the network file is vendored; weights (55 MB) are gitignored and fetched with `fusion-service/download_weights.sh`.
- Fusion data = AANLIB pairs via github.com/xianming-gu/Havard-Medical-Image-Fusion-Datasets (the Harvard site has no bulk download).
- `llmModel` default `qwen2.5:3b` until the Prompt 9 benchmark. JWT 8 h (§11.1, `JWT_EXPIRES_IN`).
- Permission scopes `ownStatus` / `ownDept` / `ownLink` are passed on as `req.permissionScope`; the handlers that own the data (roster, stats, public routes) must enforce them.
- Seeded triage stores §8.2 labels as-is (`1–3 days`, `Moderate`). Chips limited to keys that follow unambiguously from §8.3 labels; the full chip-key list comes in Prompt 3.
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
- Hindi names (please review): M सामान्य चिकित्सा · O अस्थि रोग · N न्यूरोलॉजी · G-REG पंजीकरण काउंटर · G-WAIT प्रतीक्षा कक्ष · E-1 आपातकालीन विभाग · 101/102/103/201/202/301 कमरा NNN (matches §14.2 voice text) · L-1 नमूना संग्रह प्रयोगशाला · R-1 रेडियोलॉजी – एक्स-रे · R-2 रेडियोलॉजी – सीटी/एमआरआई · R-3 रेडियोलॉजी – पीईटी

## Known issues
- npm 11 `allowScripts` warns about esbuild/fsevents install scripts; harmless (esbuild binary ships via `@esbuild/darwin-arm64`). Dev server and build work.
- Default `python3` is 3.13; fusion-service uses `/opt/homebrew/bin/python3.11` (already installed).
- SwinFusion repo has no licence (academic use + citation only); AANLIB images are educational use, cite the atlas.
- SwinFusion output background is dark grey rather than pure black (cosmetic).
- Seeded past visits use placeholder triage (`confidence: 'MEDIUM'`, empty reasons, `llmStatus: 'SKIPPED'`); the real values come from the triage pipeline (Prompt 3).
- Room `mapX/mapY` are placeholder grid values.
- Not in this phase: §24 symptom templates (Prompt 13), housekeeping job (§18), fusion demo uploads (Prompt 10).
- Permission scopes are not yet enforced: "own status only" (roster), "own dept" (stats/audit) and "own link" (public visit) must be enforced in the routes in Prompt 4.
- Review consults overwrite `consultStartAt`/`consultEndAt` (one pair per visit in §16), so a visit's first-consult duration is lost once it is reviewed (accepted for v0.1).
- T7 (`expireMissed`), T13 (`expireReviews`) and T16 (`closeDay`) are functions only; nothing schedules them yet (housekeeping phase).
- The event sink isn't connected to Socket.IO yet (Prompt 4). Routes must also enforce E1 (block only non-COMPLETED same-day visits, so E14 re-registration works).
- The server now needs local Mongo running (`brew services start mongodb-community`).

## Next step
- Prompt 3 from BUILD_PLAN.md (triage: keywords + rules, no LLM yet).
