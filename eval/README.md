# Evaluation (PRD §25)

| Folder | What | Run | Report |
|---|---|---|---|
| `triage_eval/` | Triage LLM benchmark (Prompt 9) | `npm run bench:triage` | `triage_eval/results/REPORT.md` |
| `fusion_eval/` | SwinFusion vs averaging and max selection (§10.7, §25.4) | `npm run eval:fusion` | `fusion_eval/REPORT.md` |
| `queue_sim/` | SimPy queue simulation, FIFO vs AROGYAflow (§25.1) | `npm run eval:queue` | `queue_sim/REPORT.md` |

## Setup (once)
- `npm run eval:setup` creates `eval/.venv` (Python 3.11) from `eval/requirements.txt`: numpy, pandas, scipy, matplotlib, simpy and pytest. It needs `python3.11` on the PATH or at `/opt/homebrew/bin/python3.11`; `PYTHON=/path/to/python3.11` overrides.
- The fusion evaluation also needs the fusion service's own venv and weights: `fusion-service/.venv` and `fusion-service/download_weights.sh` (see the root README). Nothing extra is installed into that venv.

## Fusion evaluation in two steps
1. `fusion_eval.py` (in `fusion-service/.venv`) imports `fusion-service/app` and runs every pair in `datasets/fusion` through SwinFusion, averaging and max selection. It writes `results/per_pair.csv`, `results/run_info.json` and the grid's images in `results/examples/` (gitignored).
2. `summarize.py` (in `eval/.venv`) writes `results/summary.csv`, `results/tables.md` (the generated tables) and `results/grid.png`.

`REPORT.md` is written by hand from `tables.md`.

## Queue simulation
1. `export_settings.ts` (tsx) writes `queue_sim/settings.json` from `server/src/config/settingsDefaults.ts`. The simulator reads only this file, so no number is copied by hand.
2. `make_golden.ts` (tsx) runs the real server queue functions (`computeNewLaneOrder`, `computeReviewLaneOrder`, `callableReviews`, `chooseNext`) on seeded random fixtures and writes `queue_sim/golden.ndjson` (one case per line). `tests/test_golden.py` checks that the Python port (`ordering.py`) gives identical results.
3. `run_sim.py` (in `eval/.venv`) runs `sim.py` for every scenario and writes `results/` (CSVs, `tables.md` and the charts).

`npx tsc -p eval/queue_sim/tsconfig.json` typechecks the two tsx scripts (strict).

## Tests
`npm run test:eval` first regenerates `settings.json` and `golden.ndjson` from the current server code, then runs pytest from `eval/` (`pytest.ini`) in `eval/.venv`. It is not part of `npm test`.
