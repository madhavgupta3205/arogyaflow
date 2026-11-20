#!/usr/bin/env bash
# Starts the fusion service for `npm run dev` (PRD §10.4, port 8001).
# Never exits on its own: concurrently -k would stop the server and client with it, and the
# server must keep working when fusion is down (E21). Ctrl-C still stops everything.
cd "$(dirname "$0")"
PORT="${FUSION_PORT:-8001}"

idle() {
  echo "$1"
  echo "The server keeps running; fusion will be marked FAILED and the originals shown (E21)."
  while true; do sleep 3600; done
}

[ -x .venv/bin/python ] || idle "Fusion service not started: no venv. Run: python3.11 -m venv fusion-service/.venv && fusion-service/.venv/bin/pip install -r fusion-service/requirements.txt"
if [ "${FUSION_MODEL:-on}" != "off" ] && [ ! -f weights/swinfusion_pet_mri.pth ]; then
  idle "Fusion service not started: weights missing. Run: fusion-service/download_weights.sh"
fi

echo "Fusion service starting on http://localhost:$PORT (loading SwinFusion once, then warm-up)…"
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" --log-level warning
idle "Fusion service stopped (exit $?)."
