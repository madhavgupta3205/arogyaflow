# AROGYAflow

AI-assisted OPD workflow for a demo Indian government hospital. Final-year capstone, academic prototype. `PRD.md` is the spec.

## Repo layout

```
client/          React + Vite + TypeScript, Tailwind, shadcn/ui   (port 5173)
server/          Node + Express + TypeScript, Socket.IO, Mongoose (port 4000)
fusion-service/  Python FastAPI service for MRI+PET fusion        (added later)
eval/            Python evaluation scripts (queue_sim, triage_eval, fusion_eval)
datasets/        MRI–PET pairs etc. (gitignored)
uploads/         runtime uploads (gitignored)
```

## Setup on a Mac (Apple Silicon)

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
   Default URI: `mongodb://127.0.0.1:27017/arogyaflow`.
4. **Ollama (local LLM, no paid APIs):** install the app from ollama.com or `brew install ollama`, then pull the model chosen in PRD §28 (for example `ollama pull qwen2.5:3b`). It serves on `http://localhost:11434`.
5. **Python 3.11** (only needed later for `fusion-service/` and `eval/`):
   ```bash
   brew install python@3.11
   python3.11 --version
   ```
   **Fusion model weights** (55 MB, not in git): run `fusion-service/download_weights.sh` once on a fresh machine to fetch the SwinFusion MRI–PET weights into `fusion-service/weights/`.
6. **Install JS dependencies and env file:**
   ```bash
   cd ~/Desktop/arogyaflow
   npm install
   cp server/.env.example server/.env
   ```

## Run

```bash
npm run dev
```

Starts the server on http://localhost:4000 and the client on http://localhost:5173. The client proxies `/api` and `/socket.io` to the server, so open http://localhost:5173 in the browser.

Health check: `curl http://localhost:5173/api/health` → `{"ok":true}`.

## Demo day (and after-hours rehearsals)

Demo mode lives on Staff Desk → **Demo** (`/staff/demo`, staff login). It is off until you press **Start**; every simulated record is marked and **Reset** removes only those.

1. **After 16:00 (OPD close time), move the close times first.** Otherwise the day-end job closes every waiting patient within a minute:

   ```bash
   npm run settings -w server -- opdCloseTime=23:59 registrationCloseTime=23:00
   ```

   The running server picks this up on the next request (no restart). `npm run settings -w server` with no arguments shows the current values; `opdCloseTime=default registrationCloseTime=default` (or `npm run seed`) puts the §18 defaults back.
2. Start Ollama and `npm run dev` (fusion needs the `datasets/fusion` MRI/PET pairs and the SwinFusion weights).
3. On the Demo page: **Preload morning** (~40 patients who arrived over the last 100 minutes), then **Start**.
4. To present live patients in one department, set it to **0%** in *Department mix* before Preload/Start: the bots never register patients there, and bot doctors never call real patients, so that department's queue holds only the patients you register.
5. Open the Doctor View as the doctor you will drive. While that page is open the bots leave that doctor alone (the Demo page shows "Human (Doctor View open)").
6. Afterwards: **Stop**, **Reset**, and put the close times back.

`npm run db:counts -w server` prints document counts (all and simulated), handy to check that Reset left the seeded data alone.

## Other commands

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript (strict) check for server and client |
| `npm test` | Server unit tests (Vitest) |
| `npm run lint` | ESLint over the whole repo |
| `npm run format` / `npm run format:check` | Prettier write / check |
| `npm run build` | Production build of server and client |
