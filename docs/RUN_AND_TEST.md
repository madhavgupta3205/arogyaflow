# Run and test

How to install, seed, run and test AROGYAflow on a Mac with Apple Silicon. The full original steps are in `README.md`. This page is the short version.

## 1. Install (once)

You need Homebrew, Node 22 or newer (`.nvmrc` says 22), MongoDB, Ollama and Python 3.11.

```bash
brew install node git python@3.11
brew tap mongodb/brew && brew install mongodb-community
brew services start mongodb-community      # MongoDB at mongodb://127.0.0.1:27017/arogyaflow
brew install ollama                        # or the app from ollama.com; start it
ollama pull llama3.2:3b                    # the triage model (Settings llmModel)
```

In the repo:

```bash
npm install                                # client + server (npm workspaces)
cp server/.env.example server/.env         # PORT, MONGODB_URI, OLLAMA_URL, FUSION_URL, JWT_SECRET
```

Fusion service (Python venv, pretrained weights, demo images):

```bash
python3.11 -m venv fusion-service/.venv
fusion-service/.venv/bin/pip install -r fusion-service/requirements-dev.txt
fusion-service/download_weights.sh             # authors' pretrained SwinFusion PET-MRI weights, 55 MB
fusion-service/scripts/download_dataset.sh     # 20 AANLIB MRI–PET pairs → datasets/fusion/
```

Evaluation venv and the e2e browser:

```bash
npm run eval:setup                 # creates eval/.venv (numpy, pandas, scipy, matplotlib, simpy, pytest)
npx playwright install chromium    # once, for the e2e tests
```

Nothing here is required for the rest to work:
- Without Ollama, triage uses keywords and rules only.
- Without the fusion venv or weights, the app runs, fusion is marked FAILED, and doctors see the original images.

## 2. Seed

```bash
npm run seed -w server
```

This **resets the database**. It adds departments, rooms, doctors, today's roster, 15 returning patients and 3 story patients. Queues start empty. It also puts the Settings defaults back.

Logins (the password is `demo1234` for all of them):

| Role | Email |
|---|---|
| Staff | `staff1@arogya.demo`, `staff2@arogya.demo` |
| Technician | `tech1@arogya.demo` |
| Doctors, Medicine | `anil@`, `harpreet@`, `rajeev@arogya.demo` |
| Doctors, Orthopaedics | `simran@`, `vikram@arogya.demo` |
| Doctors, Neurology | `neha@arogya.demo` |

## 3. Run

```bash
npm run dev
```

This starts three things together (root `package.json`, `concurrently`):
- the server at http://localhost:4000 (`npm run dev -w server`)
- the client at http://localhost:5173 (`npm run dev -w client`)
- the fusion service at http://localhost:8001 (`fusion-service/run.sh`)

Open **http://localhost:5173**. The client forwards `/api` and `/socket.io` to the server.
Health check: `curl http://localhost:5173/api/health` should give `{"ok":true}`.
Fusion health: `curl http://localhost:8001/health`.

Phones on the same Wi-Fi can open `http://<mac-ip>:5173`. College Wi-Fi often blocks this. Use a phone hotspot instead.

## 4. Test

| Suite | Command | Needs |
|---|---|---|
| Typecheck (server + client) | `npm run typecheck` | — |
| Server + client unit tests (Vitest) | `npm test` | — (server tests use an in-memory MongoDB) |
| Server only | `npm test -w server` | — |
| Fusion service (pytest) | `npm run test:fusion` | `fusion-service/.venv` |
| Evaluation (pytest, incl. golden check) | `npm run test:eval` | `eval/.venv` |
| End-to-end (Playwright) | `npm run e2e -w client` | Chromium installed, MongoDB running |
| Lint / format | `npm run lint`, `npm run format:check` | — |

**Full test suite** = `npm test` + `npm run test:fusion` + `npm run test:eval` + `npm run e2e -w client`.

Notes:
- `npm run e2e -w client` starts its own server with `LLM_MODE=off FUSION_METHOD=average`. It **reseeds the dev database**.
- `npm run test:eval` first regenerates `eval/queue_sim/settings.json` and `golden.ndjson` from the current server code.
- `test:fusion` and `test:eval` are not part of `npm test`.

## 5. Evaluations (they produce the report numbers)

| Command | What | Output |
|---|---|---|
| `npm run eval:queue` | SimPy queue simulation, FIFO vs AROGYAflow | `eval/queue_sim/results/`, `REPORT.md` |
| `npm run eval:fusion` | SwinFusion vs averaging and max selection, raw and masked (needs dataset and weights) | `eval/fusion_eval/results/`, `REPORT.md` |
| `npm run bench:triage` | Triage benchmark, 30 cases (needs Ollama) | `eval/triage_eval/results/` |

## 6. Demo-day checklist (from README.md)

Demo mode is on Staff Desk → **Demo** (`/staff/demo`, staff login). It stays off until you press **Start**. Every simulated record is marked, and **Reset** removes only those records.

1. **Close heavy apps** (browsers with many tabs, IDEs, video, Photos) and check swap in Activity Monitor. On an 8 GB Mac, memory pressure slows the LLM past the 6 s timeout, and triage then falls back to rules.
2. **Reseed** for a clean start: `npm run seed -w server`. This also puts the Settings defaults back.
3. **After 16:00 (OPD close time), move the close times.** Otherwise the day-end job closes every waiting patient within a minute:
   ```bash
   npm run settings -w server -- opdCloseTime=23:59 registrationCloseTime=23:00
   ```
   The running server picks this up on the next request, so no restart is needed. `npm run settings -w server` with no arguments shows the current values. `opdCloseTime=default registrationCloseTime=default` puts the defaults back. Do not Preload between 00:00 and 01:40 IST, because some arrivals would be dated the day before.
4. **Start Ollama** (the app, or `ollama serve`), then `npm run dev`. The server sends a warm-up call to the model on start. Wait for the log line "Fusion service: up at … (swinfusion, mps)".
5. On the Demo page, set **Medicine to 0%** in *Department mix* **before** Preload/Start. The bots then never register Medicine patients, and bot doctors never call real patients. So the Medicine queue holds only the patients you register live. Drive Dr. Anil Sharma (`anil@arogya.demo`) for them.
6. **Preload morning** (about 40 patients who arrived over the last 100 minutes), then **Start**.
7. Open the Doctor View as the doctor you will drive. While that page is open, the bots leave that doctor alone. The Demo page shows "Human (Doctor View open)".
8. Afterwards: **Stop**, **Reset**, and put the close times back (or reseed).

Rehearsal:
- `npm run demo:soak -w server -- --round full --minutes 10` (or `--round medicine-free --minutes 5`) runs a demo session against a running `npm run dev`. It reports errors, triage and fusion timings, and memory.
- `npm run db:counts -w server` prints document counts (all and simulated). Use it to check that Reset left the seeded data alone.
