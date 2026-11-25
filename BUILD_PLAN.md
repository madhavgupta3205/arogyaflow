# AROGYAflow — 7-day build plan (15–22 Nov 2026)

**Goal:** the whole PRD working end-to-end by Sun 22 Nov. 23–28 Nov is for evaluation, report, slides and rehearsal.
**Rule:** finish the core loop first (by Thu 19 Nov). Everything after that is layered on top. If a day slips, cut from the "cut list" at the bottom, never from the core loop.

---

## How to work with Claude Code (read once)

1. Put `PRD.md` (the latest one, with §8A) and `CLAUDE.md` in the repo root. Claude Code reads `CLAUDE.md` automatically every session.
2. **One phase = one fresh session.** Run `/clear` (or start a new session) before each phase prompt below. Long sessions get worse.
3. For big phases, start in **plan mode** (press `Shift+Tab` until it shows *plan mode on*), paste the prompt, read the plan, then approve it to let Claude code.
4. Every prompt ends with "run tests/typecheck and show output". Don't accept "done" without seeing it pass.
5. **Commit after every phase** (`git commit`). If something breaks badly: `Esc` to stop, `Esc Esc` or `/rewind` to undo, or `git checkout` back to the last commit.
6. If you've corrected Claude twice on the same thing, `/clear` and re-prompt with what you learned.
7. **Two terminals, one writer.** Terminal **BUILD** is the only one that edits files, installs packages, writes PROGRESS.md or commits. Terminal **REVIEW** always runs in plan mode (read-only): it reviews committed work and runs tests. Exception: Python-only fusion work (Day 5) may write in REVIEW, because it only touches `fusion-service/` and `eval/` and never `package-lock.json` or `PROGRESS.md`.
8. **Before every prompt** run `git status` in the Shell. It must say "working tree clean". If not, finish or commit the previous step first.
9. **PROGRESS.md is the memory between sessions.** Every BUILD prompt reads it and updates it before committing; nothing else writes it.
10. After each phase, click through the app yourself for 5 minutes. You're the person presenting it.

### Self-check block (paste at the end of every BUILD prompt)
```
Before showing me the plan, check it yourself:
1. Read only the PRD sections named above, CLAUDE.md and PROGRESS.md.
2. Include a checklist mapping every requirement in those sections to the file/function/test that covers it. Mark anything missing as NOT COVERED.
3. Put anything you'd be guessing about under "Open questions". If none, write "No open questions".
4. List the folders you'll touch. Don't build anything from later phases.
After I approve: build it, run typecheck and the full test suite, fix until both pass, show the final output, update PROGRESS.md, and commit.
```

### Review prompt template (REVIEW terminal, plan mode)
```
Review commit(s) <what> against PRD <sections>, CLAUDE.md and the approved decisions in PROGRESS.md (treat those as correct). Run the server tests yourself (don't modify anything). Only report problems that affect correctness, security, the PRD or the arogya-ui skill — no style or refactoring. Numbered list: severity (High/Medium/Low), file:line, problem, fix. If nothing is wrong, say so.
```
Then in BUILD: "A reviewer found: [High + Medium items]. Fix each with a test that would have caught it, run typecheck + tests, update PROGRESS.md, commit as 'Fix <phase> review findings'."

---

## Status
- ✅ Day 0 (scaffold, fusion spike: SwinFusion confirmed) · ✅ Day 1 (Prompts 1–3 + review fixes)

## Day 0 — Sun 15 Nov (evening): setup

**You do (≈1 hour):**
```bash
# tools (Homebrew)
brew install node git python@3.11
brew tap mongodb/brew && brew install mongodb-community && brew services start mongodb-community
brew install ollama            # or install the Ollama app from ollama.com
ollama serve                   # if not running as an app
ollama pull qwen2.5:3b
ollama pull llama3.2:3b
ollama pull qwen2.5:7b         # only if you have 16 GB+ RAM

mkdir -p ~/Desktop/arogyaflow && cd ~/Desktop/arogyaflow && git init   # already done if you followed PLAYBOOK §1.3
# copy PRD.md and CLAUDE.md here, then:
claude
```

**Prompt 0 — scaffold**
```
Read PRD.md §23 (tech stack + repo layout) and CLAUDE.md. Scaffold the monorepo exactly as in §23.2 with npm workspaces for client and server, TypeScript strict everywhere, ESLint + Prettier, Vitest in server, Tailwind + shadcn/ui in client, and a root `npm run dev` that starts both (server on 4000, client on 5173 with /api and socket proxied to the server). Create empty folders for fusion-service, eval, datasets and uploads with .gitignore entries for datasets/ and uploads/. Add a README with setup steps for my Mac. Don't build any features yet. Run typecheck and the (empty) test suite, show output, then commit.
```

**Parallel session — fusion spike (start tonight, it can take a while)**
```
Read PRD.md §10 and §25.4. I'm not an ML person, so explain each step in one plain sentence. In fusion-service/: (1) find an open-source hybrid CNN-Transformer image fusion model that supports medical MRI–PET/SPECT fusion and has downloadable pretrained weights (SwinFusion is the first candidate; check its repo, licence and weights). (2) Find a public source of aligned MRI–PET brain image pairs (Harvard Whole Brain Atlas is the first candidate) and download about 20 pairs into datasets/fusion/. (3) Get the model to fuse ONE pair on my Mac (MPS, else CPU) and save the output image. Also produce the simple averaging baseline for the same pair. Report what worked, what didn't, and any blockers. Do not build the FastAPI service yet.
```

---

## Day 1 — Mon 16 Nov: backend core + triage rules

**Prompt 1 — data, seed, auth, settings** (plan mode)
```
Read PRD.md §4, §5, §16, §18, §24. Implement in server/: all Mongoose models from §16 (include CaseSummary and the extra AuditLog actions listed in §8A.12), the Settings document with §18 defaults plus the §8A.12 summary settings, a seed script (`npm run seed`) creating departments, rooms, doctors, users (password demo1234), today's roster, 15 returning patients with past visits, and 3 "story" patients per §8A.10. Add JWT login (§17.1) and role middleware matching the §4.2 permission matrix. Write tests for login and role checks. Run typecheck + tests, show output, commit.
```

**Prompt 2 — visit state machine + queue engine** (plan mode — this is the heart)
```
Read PRD.md §6 and §7 carefully. Implement server/src/services/visits (state machine: every transition T1–T16 as a function that validates the from-state and records side effects) and server/src/services/queue as PURE functions: computeNewLaneOrder (§7.2 incl. cap, rejoin insertion §7.4, tie-breaks), callable reviews with reservation (§7.3), chooseNext (§7.5 interleave), estimateWait (§7.7). Then the atomic claim for call next. Write Vitest tests covering: the §7.2 worked example (order B, A, C), cap at 90 min, rejoin after 2, 3:1 interleave, review reserved 30 min then open to dept, empty New lane takes review, two simultaneous claims never get the same visit, referral keeps original arrivalAt. Run tests, show output, commit.
```

**Prompt 3 — triage (keywords + rules, no LLM yet)**
```
Read PRD.md §8 (skip §8.7 for now). Implement server/src/services/triage: keywords.ts (§8.5, English + Hinglish + Devanagari), rules.ts as data (§8.6 incl. age ≥ 65 modifier), confidence.ts (§8.8, treating LLM as SKIPPED), and a triage service that runs the pipeline with the LLM step stubbed out. Write table-driven tests: every red flag in §8.5 fires from chips and from text in all three scripts; each §8.6 rule produces its band and reason. Run tests, show output, commit.
```

---

## Day 2 — Tue 17 Nov: API, live updates, Staff Desk

Order (BUILD writes, REVIEW only reads):

| # | BUILD terminal | REVIEW terminal (plan mode) |
|---|---|---|
| 1 | Prompt 4 | – |
| 2 | Prompt 5a (design system) | Review Prompt 4 (runs alongside step 2; safe, read-only) |
| 3 | Fix Prompt 4 findings | – |
| 4 | Prompt 5b (Staff Desk) | – |
| 5 | You: 10-min hands-on check | – |
| 6 | – | Review Prompts 5a + 5b |
| 7 | Fix findings, `git push` | – |

**Prompt 4 — REST API + Socket.IO + housekeeping**
```
Read PRD.md §15, §17 (all subsections except 17.8 fusion and the case-summary endpoints), §12.1–§12.2, §18 (housekeeping paragraph), §21 E1/E14/E24/E29 and PROGRESS.md (Known issues). Build the REST API on top of the existing services with zod validation and role checks, the Socket.IO server with rooms and events exactly as in §15 (replace the no-op event sink), and the 60-second housekeeping job (T7, T13, T16, reservation expiry).
Must also include, from PROGRESS.md:
- Enforce the permission scopes: doctors change only their own roster status; "own dept" for stats/audit reads; the public visit route returns only that visit's data.
- E1 duplicate-registration block applies only to non-COMPLETED visits in the same dept and day, so E14 re-registration works.
- Red-flag override and band-change reasons pass through the registration route to the service.
- Housekeeping catch-up (E29): if the server was down at close time, run closeDay for each missed past date only, never today.
Supertest tests: register → queue → call next → complete; order tests → upload → reports ready → check-in → review; 409 on duplicate registration; re-registration after no-show; each permission scope; a socket test that a call emits visit:called to the dept and visit rooms.
[+ self-check block]
```
Review in REVIEW with the template: commit = Prompt 4; sections = §12.1–§12.2, §15, §17, §18, §21 E1/E14/E24/E29. Extra checks: every in-scope endpoint matches §17; permission scopes enforced; each state change emits the §15 event to the right rooms; housekeeping never closes today's visits; public routes leak nothing beyond §17.9. Tell it to run **server** tests only (BUILD is editing client/ at the same time).

**Prompt 5a — design system (client only)**
```
Read the arogya-ui skill fully, plus PRD §11 (screen list only) and §14.1. Work only in client/. Build the design system before any feature screens:
1. Tailwind theme tokens + CSS variables exactly per skill §2 (colours incl. band/lane, radius, spacing). No raw hex in components.
2. Fonts via @fontsource packages (offline-safe at the venue): IBM Plex Sans, IBM Plex Sans Devanagari, IBM Plex Mono; tabular numbers for times and tokens.
3. Restyle shadcn primitives to the skill (button, input, select, checkbox, table, dialog, toast, skeleton) and add BandChip, LaneChip, StatusChip, AiTag, RedFlagBanner.
4. AppShell (220 px left nav, 52 px top bar) and PublicShell (mobile/TV).
5. A /dev/styleguide route showing every component in every state (all bands, lanes, statuses, red-flag banner, empty/loading/error rows, long Indian names, Hindi text).
6. Playwright as a client dev dependency + `npm run shots -w client -- <routes>` saving screenshots at 1366×768, 390×844, 1920×1080 into client/.shots (gitignored).
Then screenshot the styleguide, look at the images yourself, check against skill §1 (banned list) and §6, fix, and repeat once.
[+ self-check block, but item 2 = "list each skill section and how you satisfy it"]
```
**You:** run `npm run dev`, open http://localhost:5173/dev/styleguide and look at it yourself. This decides the look of the whole app; say now if anything looks generic.

**Prompt 5b — client shell + Staff Desk**
```
Read PRD §11.1, §11.2, §12.3, §13, §8.9, the arogya-ui skill and PROGRESS.md. Use ONLY the existing design-system components (see /dev/styleguide). Don't invent new styles.
Build: API client with JWT; socket hook that invalidates TanStack Query caches on §15 events; login with role redirect; the full Staff Desk — Register (phone lookup + autofill, duplicate warning, chips with Hindi labels, free text, triage card with reasons/confidence/red-flag banner, mandatory reason for band change or red-flag override, confirm, printable 80 mm slip with QR), Queues (per dept, New/Review lanes, band change), Check-in, Missed (countdown + rejoin), Roster, Emergency handoff panel. Stats/Audit/Demo stay placeholders. Keyboard flow per §11.2a. Real empty/loading/error states everywhere.
After building, verify yourself:
1. Reseed; start server + client; a Playwright script logs in as staff1@arogya.demo, registers a routine patient, a red-flag patient (override with reason) and a duplicate (expects the warning), then checks the queue order. Run until it passes.
2. Screenshot every Staff Desk page and the slip at 1366×768 with `npm run shots`; review against arogya-ui §1 and §6; fix; repeat once.
3. Typecheck + all tests.
[+ self-check block; item 2 = checklist of every element of §11.2 a–e, §12.3 and §8.9 → component]
```
**You (10 min):** log in as staff1@arogya.demo / demo1234 and try: Fever 1–3 days → Priority + slip with QR; "seene mein dard aur pasina", age 55 → red banner, confirm without reason must be refused; same phone + dept again → duplicate warning; a seeded phone → autofill + history; Queues order makes sense, band change asks for a reason; put a doctor on break in Roster; screenshot anything that looks generic.

Review 5a + 5b in REVIEW with the template: sections = §11.1, §11.2, §12.3, §13, §8.9 + arogya-ui skill. Extra checks: every §11.2 element works; reasons mandatory per §8.9; slip has exactly §12.3 (no band/symptoms); nothing from the banned list; empty/loading/error states exist; no hard-coded colours; it may take its own screenshots with `npm run shots`.

---

## Day 3 — Wed 18 Nov: Doctor View, TV, Patient Page

**Prompt 6 — Doctor View**
```
Read PRD.md §11.3. Build the Doctor View: top bar with status toggle and counters, live New/Review lists (reviews reserved to me marked "Yours"), Call next, Call specific with reason, CALLED state with Start consult / Not here, consult screen (triage card, history, notes, Complete, Order tests, Refer, Change band), review screen with test files. Leave a placeholder slot for the fusion viewer and the case summary card. Verify with two doctors logged in in two browsers that call next never gives the same patient. Typecheck, commit.
```

**Prompt 7 — TV board, Patient Page, i18n, voice**
```
Read PRD.md §11.5, §11.6, §12, §14. Build /tv (columns per dept, Now calling, three lane blocks, ticker, Enable sound, Hindi + English speech via speechSynthesis with a non-overlapping queue) and /p/:publicId (mobile-first status cards for every status, timeline, almost-your-turn banner, CALLED alert with vibration, rules link), plus /rules. Add i18next with en.json and hi.json for these pages only. TV must never show names, scores or symptoms. Verify on a phone over the Mac's local IP. Typecheck, commit.
```

---

## Day 4 — Thu 19 Nov: test loop + real LLM → CORE LOOP DONE

**Prompt 8 — Diagnostics Desk + review loop**
```
Read PRD.md §9 and §11.4. Build the Diagnostics Desk (Lab/Radiology tabs, worklist order per §9.4, upload drawer with drag-and-drop, cancel with reason) and wire uploads (multer, type/size checks, authenticated file route). Make sure completing the last test sets REPORTS_READY, check-in creates the review token, and the patient page shows test locations and "reports ready". Run the full §6.4 demo story steps 2–6 manually (skip fusion) and tell me any step that fails. Commit.
```

**Prompt 9 — Ollama LLM triage + benchmark**
```
Read PRD.md §8.4, §8.7, §8.8, §8.10. Implement llm.ts calling Ollama /api/chat with temperature 0, JSON-schema format, keep_alive, a warm-up call on server start, a 6 s timeout and zod validation; plug it into the triage pipeline with the merge and confidence rules. Then write eval/triage_eval/benchmark.ts that runs 30 mixed English/Hinglish/Hindi symptom sentences through each installed model (qwen2.5:3b, llama3.2:3b, qwen2.5:7b if present) and reports extraction accuracy, red-flag recall and median latency. Recommend the model and set llmModel in Settings. Verify that stopping Ollama still lets registration work (fallback). Commit.
```

✅ **Milestone check (end of Thu):** register → triage → queue → call → consult → order tests → upload → check-in → review → complete works live on TV, patient phone and doctor screen. If not, Friday morning goes here first.

---

## Day 5 — Fri 20 Nov: fusion

**Prompt 10 — fusion service + viewer**
```
Read PRD.md §10 and the notes from the fusion spike. Build fusion-service as FastAPI (GET /health, POST /fuse with method=model|average) using the model that worked in the spike, YCbCr colour handling per §10.3, and metrics EN, SSIM, MI, Qabf. In the server, trigger fusion when both MRI and PET orders of a visit are completed (§9.5), save the PNG and metrics, emit fusion:changed, and add POST /fusion/:visitId/run and GET /fusion/:visitId/image. In the Doctor View review screen, build the viewer: MRI | PET | Fused with synced zoom, blend slider, "visual aid only" label, collapsible metrics. Handle fusion failure per E21. Add a Technician helper to upload a dataset pair quickly for demos. Test end to end, commit.
```

**Prompt 11 — fusion evaluation**
```
Write eval/fusion_eval/fusion_eval.py per PRD §10.7 and §25.4: run the model and the averaging baseline (and max-selection) on all pairs in datasets/fusion, output a CSV and a mean ± std table of EN, SSIM, MI, Qabf, a 4-example image grid, and inference time on this Mac. Explain the results to me in plain words. Commit.
```

---

## Day 6 — Sat 21 Nov: case summary, stats, demo mode

**Prompt 12 — LLM case history summary** (plan mode)
```
Read PRD.md §8A fully. Build server/src/services/summary (buildInput, facts, prompt, validate, service) with the hybrid design: code builds counts, timeline, tests, open items; the LLM writes only overview, key points, recurring issues and advice with visitRef citations; drop items citing unknown visits, recurring issues with < 2 refs, and advice whose dose isn't in the cited visit; discard if > half dropped. Add caching by inputHash with "Out of date", prefetch on CALLED, concurrency 1 with a queue of 5, 25 s timeout and the structured fallback. Add the three endpoints and the summary:changed event, and the doctor card per §8A.7 with source chips that open the visit in History, Copy to notes, and feedback. Unit-test facts and citation validation. Confirm triage latency is unchanged while a summary runs. Commit.
```

**Prompt 13 — Stats, Audit, Demo mode**
```
Read PRD.md §19 and §20. Build the Stats page (§20.2 with a Recharts bar chart of average wait per band), the Audit page with filters, and Demo mode: Preload morning, Start/Stop/Reset, arrival interval, band and department mix, real triage toggle, auto-doctors (skip doctors logged in by a human), auto-technician that uses dataset MRI/PET pairs, auto check-in, ~60 symptom templates, bot doctors writing templated notes (§8A.10). All simulated records isSimulated=true; Reset removes only those. Run demo mode for 10 minutes and report any errors. Commit.
```

---

## Day 7 — Sun 22 Nov: simulation, wayfinding, polish

**Prompt 14 — queue simulation**
```
Write eval/queue_sim per PRD §25.1 using SimPy, reading the same config values as the server. Compare FIFO vs AROGYAflow for 2 and 3 doctors, 40–70 arrivals/hour, 20 seeds. Output charts and a table: median and p90 wait per band, max routine wait, % over 90 min, review wait. Explain the results to me in plain words. Commit.
```

**Prompt 15 — wayfinding** — **Dropped (2026-11-26).** v0.1 shows each test location as text (name + floor, EN/HI) on the patient page; the 2D floor map and AR wayfinding are Phase 2 (PRD §27, §28 Q2). Original prompt kept for reference:
```
Read PRD.md §5.2 and §11.5. Build a simple web floor-map page (SVG, Ground and First floor) using the rooms' mapX/mapY, highlighting a route from the Waiting Hall to the destination, opened from the patient page's "Show me the way" buttons. Hindi + English labels. Commit.
```

**Prompt 16 — acceptance sweep**
```
Use a subagent to check the app against every acceptance criterion in PRD.md §30 (AC1–AC27) and §8A.12 (AC28–AC34). For each, say PASS/FAIL with evidence (test name, command output or what you clicked). Only report gaps that affect correctness or the stated criteria. Then fix the FAILs one by one, re-run, and commit.
```

---

## After 22 Nov (not coding)
| Date | Work |
|---|---|
| 23–24 Nov | Triage validation with a doctor (30 cases, §25.2), language check (§25.3), summary evaluation (§8A.11) |
| 25–26 Nov | Update report and slides with your own results only; rules poster; architecture slide (built vs Phase 2) |
| 27–28 Nov | Rehearse the §6.4 story 3 times; record a backup screen video |
| 29 Nov | Final evaluation |

---

## Cut list (if you fall behind, cut in this order)
1. Summary prefetch on call (keep on-demand)
2. Fancy demo bots (keep Preload morning + manual)
3. Stats chart (keep the numbers table)
4. ~~Wayfinding page (show test locations as text)~~ — cut 2026-11-26 (Phase 2)
5. Manual "Try fusion again" button
6. Hindi voice (keep English voice + Hindi text)

**Never cut:** triage with fallback, queue rules, call next, test → review loop, fusion viewer with real results, patient page, TV board.

## Decisions still open
- **Patient self-registration:** build as staff-only; add pre-fill later only if there's time.
- ~~**AR vs 2D map:**~~ resolved 2026-11-26: neither in v0.1 (locations as text); both Phase 2.
- **Fusion model:** decided by the Day 0 spike. If no medical weights work by Tue, tell Claude and pick the fallback in PRD §10.2.
