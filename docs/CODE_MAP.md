# Code map

A one-line guide to every top-level folder and the files that matter. Start here if you are new.
For "where is function X", see [WHERE_IS.md](WHERE_IS.md). To run things, see [RUN_AND_TEST.md](RUN_AND_TEST.md).

## Root

| Path | What it is |
|---|---|
| `PRD.md` | The spec. The source of truth for every feature, number and rule. Sections are cited as §n. |
| `README.md` | Setup on a fresh Mac, how to run, demo-day steps, command list. |
| `PROGRESS.md` | What was built, decisions taken, known issues. |
| `BUILD_PLAN.md` | The 7-day build plan (what was built in which order). |
| `PLAYBOOK.md` | How the build was run with the AI coding assistant. |
| `CLAUDE.md` | Short rules for the AI coding assistant (stack, commands, rules that matter). |
| `package.json` | npm workspaces (`client`, `server`) and the root scripts (`dev`, `test`, `test:fusion`, `eval:*`, ...). |
| `tsconfig.base.json` | Shared strict TypeScript settings. |
| `eslint.config.js`, `.prettierrc`, `.editorconfig` | Lint and format rules. |
| `.nvmrc` | Node version (22). |
| `.claude/skills/arogya-ui/SKILL.md` | UI design rules for anything in `client/`. |

## `client/`: React web app (Vite, TypeScript, Tailwind, shadcn/ui), port 5173

| Path | What it is |
|---|---|
| `client/src/App.tsx` | Routes for every screen, React Query client and auth provider. |
| `client/src/main.tsx` | App entry: fonts, CSS, i18n, mounts `App`. |
| `client/src/api/` | `client.ts` (fetch wrapper with auth), `queries.ts` (all React Query hooks), `types.ts` (API shapes). |
| `client/src/auth/` | Login state and `require-role.tsx` (blocks pages by role). |
| `client/src/hooks/use-socket.ts` | Socket.IO connection; events refetch queries (see `lib/socket-invalidation.ts`). |
| `client/src/i18n/` | English and Hindi strings (`en.json`, `hi.json`). |
| `client/src/lib/` | Pure helpers with Vitest tests (formatting, triage result display, fusion display, stats, ...). |
| `client/src/components/` | Shared UI pieces (chips, band selector, slip, file drop zone, ...). `components/ui/` is shadcn. |
| `client/src/pages/staff/` | Staff desk: register (with triage), check-in, queues, missed list, roster, stats, audit, demo. |
| `client/src/pages/doctor/` | Doctor View: queue panel, call next, consult, order tests, refer, review, fusion viewer, case history. |
| `client/src/pages/diagnostics/` | Technician desk: worklist, result upload, fusion status panel. |
| `client/src/pages/patient/` | Public patient page (status, wait estimate, "you are called"). |
| `client/src/pages/tv/` | Waiting-room TV board. |
| `client/src/pages/rules/` | Public page that explains the queue rules. |
| `client/src/pages/login/` | Login page. |
| `client/src/pages/dev/` | Style-guide pages with fixture data (development only). |
| `client/e2e/` | Playwright end-to-end tests. `global-setup.ts` reseeds the database. |
| `client/scripts/` | `shots.ts` (screenshots), `lan.ts` (LAN URL helper). |

## `server/`: Node + Express + TypeScript API, port 4000

| Path | What it is |
|---|---|
| `server/src/index.ts` | Starts HTTP + Socket.IO, connects MongoDB, marks stale fusion runs FAILED, starts housekeeping, warms up keywords and the LLM. |
| `server/src/app.ts` | Express app: middleware and the API router. |
| `server/src/config/env.ts` | Environment variables, validated with zod (`LLM_MODE`, `FUSION_METHOD`, ...). |
| `server/src/config/settingsDefaults.ts` | Default values for every tunable number (PRD §18). |
| `server/src/config/db.ts` | MongoDB connection. |
| `server/src/auth/` | JWT, password hashing, auth middleware, role permissions. |
| `server/src/models/` | Mongoose models: `Visit` (the core document), `Patient`, `Doctor`, `Roster`, `TestOrder`, `Settings`, `AuditLog`, `CaseSummary`, ... |
| `server/src/routes/` | HTTP routes, one file per area (`visits`, `queues`, `triage`, `tests`, `fusion`, `summary`, `stats`, `demo`, ...). Each request body is checked with zod. |
| `server/src/services/triage/` | Triage pipeline: keywords, LLM extraction, red flags, band rules, confidence, signed preview. |
| `server/src/services/queue/` | Pure queue logic: score and sort, review lane, interleave, rejoin insertion, wait estimate, atomic claim. |
| `server/src/services/visits/` | Visit state machine and every transition: register, call, consult, tests, reviews, missed/rejoin, refer, day end. |
| `server/src/services/tests/` | Diagnostics worklist, result upload, file checks. |
| `server/src/services/fusion/` | Server side of fusion: picks the MRI+PET pair, calls the fusion service, stores the result. |
| `server/src/services/summary/` | LLM case-history summary with fact checking (PRD §8A). |
| `server/src/services/stats/` | Stats page numbers. |
| `server/src/services/public/` | Patient card, TV board, public rules page data. |
| `server/src/services/housekeeping/` | Job every 60 s: expire missed visits, reviews and reservations; day-end close. |
| `server/src/services/demo/` | Demo mode: simulated patients and bot doctors. |
| `server/src/services/audit/` | Writes audit log entries. |
| `server/src/socket/` | `events.ts` (event names, payloads, rooms), `server.ts` (Socket.IO server, room joining). |
| `server/src/seed/` | `npm run seed`: departments, rooms, doctors, roster, demo patients. |
| `server/src/scripts/` | CLI tools: `settings.ts`, `counts.ts`, `demo-soak.ts`. |
| `server/src/test/` | Test fixtures and in-memory MongoDB for Vitest. |
| `server/.env.example` | Copy to `server/.env`. |

## `fusion-service/`: Python FastAPI service for MRI+PET fusion, port 8001

| Path | What it is |
|---|---|
| `fusion-service/app/main.py` | FastAPI app: `GET /health` and `POST /fuse`. |
| `fusion-service/app/preprocess.py` | Image decoding and checks, pad to square, resize to 256×256, YCrCb split and recombine. |
| `fusion-service/app/fusers.py` | `SwinFusionFuser` (the pretrained model) and `average_fuse` (the baseline). |
| `fusion-service/app/masking.py` | Background mask: black where both scans are near black. |
| `fusion-service/app/metrics.py` | The four quality metrics: entropy, SSIM, MI, Qabf. |
| `fusion-service/vendor/swinfusion/network_swinfusion1.py` | SwinFusion network code, copied unchanged from the authors' repo. |
| `fusion-service/download_weights.sh` | Downloads the authors' pretrained PET-MRI weights (and the network file). |
| `fusion-service/scripts/download_dataset.sh` | Downloads 20 AANLIB MRI–PET pairs into `datasets/fusion/`. |
| `fusion-service/run.sh` | Starts the service for `npm run dev`. Waits quietly if the venv or weights are missing. |
| `fusion-service/SPIKE_NOTES.md` | Day 0 notes on why SwinFusion was chosen. |
| `fusion-service/spike/fuse_one.py` | The Day 0 one-pair spike script. |
| `fusion-service/tests/` | pytest: API, preprocessing, masking, metrics. |

## `eval/`: offline evaluations (Python, plus two tsx scripts)

| Path | What it is |
|---|---|
| `eval/README.md` | How each evaluation runs. |
| `eval/setup_venv.sh`, `eval/requirements.txt` | Creates `eval/.venv` (numpy, pandas, scipy, matplotlib, simpy, pytest). |
| `eval/queue_sim/sim.py` | SimPy model of one OPD session. |
| `eval/queue_sim/ordering.py` | Python copy of the server queue rules. |
| `eval/queue_sim/run_sim.py` | Runs every scenario, FIFO vs AROGYAflow, writes `results/`. |
| `eval/queue_sim/export_settings.ts` | Writes `settings.json` from the server defaults. |
| `eval/queue_sim/make_golden.ts` | Runs the real server queue functions and writes `golden.ndjson`. |
| `eval/queue_sim/REPORT.md` | Queue simulation write-up. |
| `eval/fusion_eval/fusion_eval.py` | Runs every pair through SwinFusion, averaging and max selection. |
| `eval/fusion_eval/stats.py` | Mean ± std, win counts, Wilcoxon test, the 3-of-4 criterion. |
| `eval/fusion_eval/summarize.py` | Builds the tables and image grid. |
| `eval/fusion_eval/REPORT.md` | Fusion evaluation write-up. |
| `eval/triage_eval/` | Triage LLM benchmark on 30 cases (`benchmark.ts`, `cases.json`, `results/REPORT.md`). |

## Other

| Path | What it is |
|---|---|
| `datasets/` | MRI–PET pairs (gitignored; filled by `download_dataset.sh`). |
| `uploads/` | Runtime result files and `fusion.png` per visit (gitignored). |
| `docs/` | These team docs. |
