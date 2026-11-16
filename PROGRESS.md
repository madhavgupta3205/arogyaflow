# Progress

## Done
- **Prompt 0 — scaffold (2026-11-15):** npm-workspaces monorepo per PRD §23.2. `server/` (Express 5 + Socket.IO + TS, Vitest), `client/` (Vite 8 + React 19 + TS, Tailwind v4, shadcn/ui Button, IBM Plex fonts, arogya-ui tokens in `client/src/index.css`). Root `npm run dev` runs both; Vite proxies `/api` and `/socket.io` to :4000. Empty `fusion-service/`, `eval/{queue_sim,triage_eval,fusion_eval}`, `datasets/`, `uploads/` (last two gitignored). Only endpoint: `GET /api/health`.

- **Fusion spike (2026-11-15, PRD §10):** SwinFusion PET-MRI weights run on Mac MPS (~1.7 s/pair, CPU ~2.0 s); 20 Harvard MRI-PET pairs in `datasets/fusion/`; one pair fused with model + averaging baseline (`fusion-service/spike/outputs/`). Details: `fusion-service/SPIKE_NOTES.md`.

## Decisions
- TypeScript pinned to `~6.0.3`: typescript-eslint 8 doesn't support TS 7 yet.
- shadcn uses the unified `radix-ui` package (current shadcn default). Button tweaked to the skill: weight 600, no shadow on outline.
- Vitest only in server for now (PRD §23.1 also lists client; add when there's client logic).
- No Mongo connection or `seed` script yet — come with models (§16) and seed (§24).
- **Fusion model confirmed (2026-11-16): SwinFusion** with its pretrained PET-MRI weights (resolves PRD §10.2 "TBD after spike"). Python 3.11 venv at `fusion-service/.venv`. Only the network file is vendored; weights (55 MB) are gitignored and fetched with `fusion-service/download_weights.sh`.
- Fusion data = AANLIB pairs via github.com/xianming-gu/Havard-Medical-Image-Fusion-Datasets (the Harvard site has no bulk download).

## Known issues
- npm 11 `allowScripts` warns about esbuild/fsevents install scripts; harmless (esbuild binary ships via `@esbuild/darwin-arm64`). Dev server and build work.
- Default `python3` is 3.13; fusion-service uses `/opt/homebrew/bin/python3.11` (already installed).
- SwinFusion repo has no licence (academic use + citation only); AANLIB images are educational use, cite the atlas.
- SwinFusion output background is dark grey rather than pure black (cosmetic).

## Next step
- Prompt 1 from BUILD_PLAN.md.
