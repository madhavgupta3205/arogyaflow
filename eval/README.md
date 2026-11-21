# Evaluation (PRD §25)

| Folder | What | Run | Report |
|---|---|---|---|
| `triage_eval/` | Triage LLM benchmark (Prompt 9) | `npm run bench:triage` | `triage_eval/results/REPORT.md` |
| `fusion_eval/` | SwinFusion vs averaging and max selection (§10.7, §25.4) | `npm run eval:fusion` | `fusion_eval/REPORT.md` |

## Setup (once)
- `npm run eval:setup` creates `eval/.venv` (Python 3.11) from `eval/requirements.txt`: numpy, pandas, scipy, matplotlib, simpy and pytest. It needs `python3.11` on the PATH or at `/opt/homebrew/bin/python3.11`; `PYTHON=/path/to/python3.11` overrides.
- The fusion evaluation also needs the fusion service's own venv and weights: `fusion-service/.venv` and `fusion-service/download_weights.sh` (see the root README). Nothing extra is installed into that venv.

## Fusion evaluation in two steps
1. `fusion_eval.py` (in `fusion-service/.venv`) imports `fusion-service/app` and runs every pair in `datasets/fusion` through SwinFusion, averaging and max selection. It writes `results/per_pair.csv`, `results/run_info.json` and the grid's images in `results/examples/` (gitignored).
2. `summarize.py` (in `eval/.venv`) writes `results/summary.csv`, `results/tables.md` (the generated tables) and `results/grid.png`.

`REPORT.md` is written by hand from `tables.md`.

## Tests
`npm run test:eval` runs pytest from `eval/` (`pytest.ini`) in `eval/.venv`. It is not part of `npm test`.
