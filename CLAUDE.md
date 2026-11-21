# AROGYAflow

AI-assisted OPD workflow for a demo Indian government hospital: triage at registration, fair per-department priority queues, test → review loop, MRI+PET image fusion, LLM case-history summary. Final-year capstone, academic prototype.

**`PRD.md` is the source of truth.** Read the relevant PRD sections before any task. Do not add features, screens or fields that aren't in the PRD; if the PRD is unclear or wrong, stop and ask me instead of guessing.

## Stack
- `client/` React + Vite + TypeScript, Tailwind, shadcn/ui, React Router, TanStack Query, socket.io-client, i18next
- `server/` Node + Express + TypeScript, Mongoose, Socket.IO, zod, Vitest + Supertest
- `fusion-service/` Python 3.11, FastAPI, PyTorch (MPS on Mac)
- `eval/` Python scripts (SimPy, pandas, matplotlib)
- MongoDB local; Ollama local at http://localhost:11434 (no paid APIs, ever)
- Dev machine: Mac, Apple Silicon

## Commands
<!-- fill in as they are created -->
- `npm run dev` — run client + server + fusion service (:8001, from `fusion-service/.venv`; the server keeps working if it is down)
- `npm test -w server` — server unit tests
- `npm run test:fusion` — fusion-service pytest (needs the venv; not part of `npm test`)
- `npm run test:eval` — eval pytest (`eval/.venv`, set up once with `npm run eval:setup`; not part of `npm test`)
- `npm run e2e -w client` — Playwright e2e (starts the server with `LLM_MODE=off FUSION_METHOD=average`)
- `npm run seed -w server` — reset and seed demo data
- **Full test suite** = `npm test` + `npm run test:fusion` + `npm run test:eval` + `npm run e2e -w client`

## Rules that matter
- TypeScript strict. Validate every request body with zod.
- Queues are **queries on the Visit collection**, never separate stored lists. Scores are computed at request time (PRD §7.2); no background job for aging.
- Call next must claim a patient atomically (`findOneAndUpdate` with `status: 'WAITING'` in the filter).
- The LLM **never** decides a triage band; rules in `server/src/services/triage/rules.ts` do. Any LLM failure must fall back without blocking the user (PRD §8.4, §8A.8).
- All tunable numbers come from the Settings document (PRD §18), not hard-coded.
- Every state change emits the Socket.IO event listed in PRD §15.
- Keep pure logic (queue ordering, callNext choice, estimates, triage rules, summary facts/validation) in pure functions with Vitest tests.
- For any work in client/, follow the `arogya-ui` skill (`.claude/skills/arogya-ui/SKILL.md`).
- After finishing a task: run typecheck and tests, show me the output, update `PROGRESS.md` (done, decisions, known issues, next step; keep it short), then commit with a clear message.
