# AROGYAflow

AI-assisted OPD workflow for a demo Indian government hospital. Final-year capstone, academic prototype. `PRD.md` is the spec; `PROGRESS.md` records what was built, every decision and the known issues.

## Repo layout

```
client/          React + Vite + TypeScript, Tailwind, shadcn/ui   (port 5173)
server/          Node + Express + TypeScript, Socket.IO, Mongoose (port 4000)
fusion-service/  Python FastAPI service for MRI+PET fusion        (port 8001)
eval/            Python evaluation scripts (queue_sim, triage_eval, fusion_eval)
datasets/        MRI–PET pairs (gitignored, downloaded by a script)
uploads/         runtime uploads (gitignored)
```

## Setup on a fresh Mac (Apple Silicon)

1. **Homebrew** (skip if installed):
   ```bash
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   ```
2. **Node 22+ and git:**
   ```bash
   brew install node git
   node -v   # must be 22 or newer
   ```
3. **MongoDB (local):**
   ```bash
   brew tap mongodb/brew
   brew install mongodb-community
   brew services start mongodb-community
   ```
   Default URI: `mongodb://127.0.0.1:27017/arogyaflow`. The server needs it running.
4. **Ollama (local LLM, no paid APIs):** install the app from ollama.com or `brew install ollama`, start it, then pull the triage model (Settings `llmModel`, PRD §8.7):
   ```bash
   ollama pull llama3.2:3b
   ```
   It serves on `http://localhost:11434`. Without Ollama, triage falls back to keywords + rules (never blocks).
5. **Python 3.11** (the fusion service and the evaluations):
   ```bash
   brew install python@3.11
   python3.11 --version
   ```
6. **Clone, install JS dependencies, env file:**
   ```bash
   cd ~/Desktop/arogyaflow
   npm install
   cp server/.env.example server/.env
   ```
7. **Fusion service** (venv, weights, demo images):
   ```bash
   python3.11 -m venv fusion-service/.venv
   fusion-service/.venv/bin/pip install -r fusion-service/requirements-dev.txt   # app + pytest
   fusion-service/download_weights.sh             # SwinFusion PET-MRI weights (55 MB) → fusion-service/weights/
   fusion-service/scripts/download_dataset.sh     # 20 Harvard (AANLIB) MRI–PET pairs → datasets/fusion/
   ```
   Without the venv or weights, `npm run dev` still runs; fusion is marked FAILED and doctors see the originals. Without `datasets/fusion`, demo-mode neurologists order CT instead of MRI + PET. The AANLIB images are for educational use; cite the Harvard Whole Brain Atlas.
8. **Evaluation venv** (SimPy, pandas, matplotlib, pytest):
   ```bash
   npm run eval:setup        # creates eval/.venv
   ```
9. **Browser for the e2e tests** (once):
   ```bash
   npx playwright install chromium
   ```
10. **Seed the demo data:**
    ```bash
    npm run seed -w server
    ```
    Resets the database: departments, rooms, doctors, today's roster, 15 returning patients and 3 story patients. No visits are dated today, so queues start empty.

### Logins (password `demo1234` for all)

| Role | Email |
|---|---|
| Staff (registration desk) | `staff1@arogya.demo`, `staff2@arogya.demo` |
| Technician (diagnostics desk) | `tech1@arogya.demo` |
| Doctors — Medicine | `anil@`, `harpreet@`, `rajeev@arogya.demo` |
| Doctors — Orthopaedics | `simran@`, `vikram@arogya.demo` |
| Doctors — Neurology | `neha@arogya.demo` |

## Run

```bash
npm run dev
```

Starts the server (http://localhost:4000), the client (http://localhost:5173) and the fusion service (http://localhost:8001). The client proxies `/api` and `/socket.io` to the server, so open http://localhost:5173 in the browser. The server keeps working if the fusion service is down.

Health check: `curl http://localhost:5173/api/health` → `{"ok":true}`.

Phones on the same Wi-Fi can open the patient page at `http://<mac-ip>:5173`. The first time, allow incoming connections for node when macOS asks. Hospital or college Wi-Fi often blocks phone → Mac traffic; use a phone hotspot.

## Demo day (and after-hours rehearsals)

Demo mode lives on Staff Desk → **Demo** (`/staff/demo`, staff login). It is off until you press **Start**; every simulated record is marked and **Reset** removes only those.

1. **Close heavy apps** (browsers with many tabs, IDEs, video, Photos) and check swap in Activity Monitor. On an 8 GB Mac, memory pressure slows the LLM past the 6 s timeout, and triage then falls back to rules.
2. **Reseed** for a clean start: `npm run seed -w server`. This also puts the §18 Settings defaults back.
3. **After 16:00 (OPD close time), move the close times.** Otherwise the day-end job closes every waiting patient within a minute:

   ```bash
   npm run settings -w server -- opdCloseTime=23:59 registrationCloseTime=23:00
   ```

   The running server picks this up on the next request (no restart needed). `npm run settings -w server` with no arguments shows the current values. `opdCloseTime=default registrationCloseTime=default` puts the defaults back. Don't Preload between 00:00 and 01:40 IST: some arrivals would be dated the day before.
4. **Start Ollama** (the app, or `ollama serve`), then `npm run dev`. The server sends a warm-up call to the model on start. Wait for the fusion log line "Fusion service: up at … (swinfusion, mps)".
5. On the Demo page, set **Medicine to 0%** in *Department mix* **before** Preload/Start. The bots never register Medicine patients and bot doctors never call real patients, so the Medicine queue holds only the patients you register live. Drive Dr. Anil Sharma (`anil@arogya.demo`) for them.
6. **Preload morning** (~40 patients who arrived over the last 100 minutes), then **Start**.
7. Open the Doctor View as the doctor you will drive. While that page is open, the bots leave that doctor alone; the Demo page shows "Human (Doctor View open)".
8. Afterwards: **Stop**, **Reset**, and put the close times back (or reseed).

Rehearsal: `npm run demo:soak -w server -- --round full --minutes 10` (or `--round medicine-free --minutes 5`) runs a demo session against a running `npm run dev` and reports errors, triage/fusion timings and memory. `npm run db:counts -w server` prints document counts (all and simulated), to check that Reset left the seeded data alone.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Server + client + fusion service |
| `npm run seed -w server` | Reset and seed the demo data |
| `npm run settings -w server -- key=value …` | Show or change Settings values (e.g. close times) |
| `npm run db:counts -w server` | Document counts, all and simulated |
| `npm run demo:soak -w server -- --round full --minutes 10` | Live demo rehearsal against a running `npm run dev` |
| `npm run typecheck` | TypeScript (strict) check for server and client |
| `npm test` | Server and client unit tests (Vitest) |
| `npm run test:fusion` | Fusion-service pytest (needs `fusion-service/.venv`) |
| `npm run test:eval` | Evaluation pytest (needs `eval/.venv`) |
| `npm run e2e -w client` | Playwright e2e. Starts its own server with `LLM_MODE=off FUSION_METHOD=average` and **reseeds the dev database** |
| `npm run shots -w client -- /route …` | Screenshots of client routes at the three target sizes (starts its own Vite) |
| `npm run eval:setup` | Create `eval/.venv` |
| `npm run eval:queue` | SimPy queue simulation, FIFO vs AROGYAflow (PRD §25.1) → `eval/queue_sim/` |
| `npm run eval:fusion` | Fusion evaluation, SwinFusion vs averaging/max, raw and masked (needs datasets + weights) → `eval/fusion_eval/` |
| `npm run bench:triage` | Triage benchmark on the 30 cases (needs Ollama) → `eval/triage_eval/results/` |
| `npm run lint` | ESLint over the whole repo |
| `npm run format` / `npm run format:check` | Prettier write / check |
| `npm run build` | Production build of server and client |

Full test suite = `npm test` + `npm run test:fusion` + `npm run test:eval` + `npm run e2e -w client`.
