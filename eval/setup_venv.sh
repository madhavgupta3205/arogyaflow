#!/usr/bin/env bash
# Creates eval/.venv (Python 3.11) with eval/requirements.txt. Run once: npm run eval:setup
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  if command -v python3.11 >/dev/null 2>&1; then PY=python3.11
  elif [ -x /opt/homebrew/bin/python3.11 ]; then PY=/opt/homebrew/bin/python3.11
  else echo "Python 3.11 not found (brew install python@3.11, or PYTHON=/path/to/python3.11)"; exit 1
  fi
fi
[ -x .venv/bin/python ] || "$PY" -m venv .venv
.venv/bin/python -m pip install --quiet --upgrade pip
.venv/bin/python -m pip install --quiet -r requirements.txt
echo "eval/.venv ready: $(.venv/bin/python --version)"
