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

## Other commands

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript (strict) check for server and client |
| `npm test` | Server unit tests (Vitest) |
| `npm run lint` | ESLint over the whole repo |
| `npm run format` / `npm run format:check` | Prettier write / check |
| `npm run build` | Production build of server and client |
