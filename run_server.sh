#!/bin/sh
# Python API on :8765 over NeuroPy; the web dev server proxies /api here. Output also goes to state/logs/server.log.
# --neuropy DIR / --python EXE override NEUROPY_ROOT / NEUROMAP_PYTHON; defaults: NeuroPy beside neuromap, the NeuroPy2 env
while [ $# -gt 0 ]; do
  case "$1" in
    --neuropy) NEUROPY_ROOT="$(cd "$2" && pwd)"; shift 2 ;;
    --python) NEUROMAP_PYTHON="$2"; shift 2 ;;
    *) echo "usage: run_server.sh [--neuropy DIR] [--python EXE]" >&2; exit 2 ;;
  esac
done
cd "$(dirname "$0")"
mkdir -p state/logs
echo "== server start $(date)" >> state/logs/server.log
PY="${NEUROMAP_PYTHON:-$HOME/miniforge3/envs/NeuroPy2/bin/python}"
[ -x "$PY" ] || PY=python3
# exported: server/project.py runs from the same root
export NEUROPY_ROOT="${NEUROPY_ROOT:-$(cd .. && pwd)/NeuroPy}"
PYTHONPATH="$NEUROPY_ROOT:." "$PY" -u -m uvicorn server.app:app --host 127.0.0.1 --port "${NEUROMAP_API_PORT:-8765}" 2>&1 | tee -a state/logs/server.log
