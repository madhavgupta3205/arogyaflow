# Progress

## Done
- **Prompt 0 — scaffold (2026-11-15):** npm-workspaces monorepo per PRD §23.2. `server/` (Express 5 + Socket.IO + TS, Vitest), `client/` (Vite 8 + React 19 + TS, Tailwind v4, shadcn/ui Button, IBM Plex fonts, arogya-ui tokens in `client/src/index.css`). Root `npm run dev` runs both; Vite proxies `/api` and `/socket.io` to :4000. Empty `fusion-service/`, `eval/{queue_sim,triage_eval,fusion_eval}`, `datasets/`, `uploads/` (last two gitignored). Only endpoint: `GET /api/health`.

## Decisions
- TypeScript pinned to `~6.0.3`: typescript-eslint 8 doesn't support TS 7 yet.
- shadcn uses the unified `radix-ui` package (current shadcn default). Button tweaked to the skill: weight 600, no shadow on outline.
- Vitest only in server for now (PRD §23.1 also lists client; add when there's client logic).
- No Mongo connection or `seed` script yet — come with models (§16) and seed (§24).

## Known issues
- npm 11 `allowScripts` warns about esbuild/fsevents install scripts; harmless (esbuild binary ships via `@esbuild/darwin-arm64`). Dev server and build work.
- Machine has Python 3.13; fusion-service/eval need 3.11 (`brew install python@3.11`) — see README.

## Next step
- Prompt 1 from BUILD_PLAN.md.
