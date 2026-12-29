"""The Python API on :8765 over NeuroPy; the web dev server proxies /api here. Output also goes to state/logs/server.log."""
import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV_PYTHON = Path.home() / 'miniforge3/envs/NeuroPy2' / ('python.exe' if os.name == 'nt' else 'bin/python')

ap = argparse.ArgumentParser(description=__doc__)
ap.add_argument('--neuropy', default=os.environ.get('NEUROPY_ROOT', HERE.parent / 'NeuroPy'), help='NeuroPy checkout (default: NEUROPY_ROOT, else beside this folder)')
ap.add_argument('--python', default=os.environ.get('NEUROMAP_PYTHON', ENV_PYTHON if ENV_PYTHON.exists() else sys.executable),
                help='Python with NeuroPy installed (default: NEUROMAP_PYTHON, else the NeuroPy2 env, else this one)')
args = ap.parse_args()
neuropy = str(Path(args.neuropy).resolve())

logs = HERE / 'state' / 'logs'
logs.mkdir(parents=True, exist_ok=True)
# NEUROPY_ROOT exported: server/project.py runs from the same root
env = {**os.environ, 'NEUROPY_ROOT': neuropy, 'PYTHONPATH': os.pathsep.join([neuropy, str(HERE)])}
server = subprocess.Popen([str(args.python), '-u', '-m', 'uvicorn', 'server.app:app', '--host', '127.0.0.1',
                           '--port', os.environ.get('NEUROMAP_API_PORT', '8765')], cwd=HERE, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
with open(logs / 'server.log', 'ab') as log:
    log.write(f'== server start {time.ctime()}\n'.encode())
    try:
        for line in server.stdout:
            for out in (sys.stdout.buffer, log):
                out.write(line)
                out.flush()
    except KeyboardInterrupt:
        server.terminate()
sys.exit(server.wait())
