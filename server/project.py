"""The one open project and the rules every write follows: one writer, and a backup first."""
import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path

from fastapi import HTTPException

from neuropy.analyses.ms_connectivity import open_project
from server import views

NEUROPY_ROOT = Path(os.environ.get('NEUROPY_ROOT', Path(__file__).resolve().parents[2] / 'NeuroPy'))
STATE_DIR = Path(os.environ.get('NEUROMAP_STATE', Path(__file__).resolve().parent.parent / 'state'))
os.chdir(NEUROPY_ROOT)   # project paths in NeuroPy are relative to its root

DATA_LOCK = threading.RLock()   # NeuroPy's loaders are not safe to run from two threads at once
STATE_LOCK = threading.Lock()   # sync routes run on a thread pool: two saves of one file would interleave
KEEP_SESSIONS = 16   # CCG arrays are memmapped: holding a session is cheap, reloading it costs seconds


class Project:
    """The open project, with per-session caches of everything slow to build."""

    def __init__(self, name: str):
        self.name = name
        self.loaded = threading.Event()
        self.failed: Exception | None = None
        self.lock = DATA_LOCK
        self.cache: dict = {}
        self.fit_jobs: list = []    # (session, segment) peak-fit blocks to compute, the first one under way
        self.fit_worker = None
        self.fitting = None         # the session whose block is being fitted: its arrays stay loaded
        self.fit_progress = [0, 0]  # pairs done, pairs in the block under way
        self.fit_rate = 0.02        # seconds per pair, as the last block took
        self.session = None         # the session whose traces were asked for last
        self.recent: list = []      # sessions with CCGs loaded, oldest first
        self.backed_up = False
        self.unsaved = 0            # edits since the last save; they live only in memory until then
        self.jitter: dict = {}      # (session, ref, tgt, res) -> {'proc', 'queue', 'result'}
        # loads behind the reply: the viewer lays out its workspace meanwhile
        threading.Thread(target=self._load, daemon=True).start()

    def _load(self):
        try:
            with DATA_LOCK:
                self.nd, self.cd, self.sd = open_project(self.name, [])
                self.sd.ensure_groups_loaded_for(list(self.cd.sessions))
                self.tags = views.load_tags(self.cd, self.sd)
                self.curves = self.cd.placefield_curves
        except Exception as e:
            self.failed = e
        finally:
            self.loaded.set()

    def cached(self, key, build):
        with self.lock:
            if key not in self.cache:
                self.cache[key] = build()
            return self.cache[key]

    def cached_at(self, key: tuple, stamp, build):
        """cached, rebuilt once *stamp* (the version of what it is built from) moves on; the old build goes."""
        with self.lock:
            for k in [k for k in self.cache if k[:-1] == key and k[-1] != stamp]:
                self.cache.pop(k)
            return self.cached((*key, stamp), build)

    def release_others(self):
        """Drop the CCG arrays of the sessions loaded longest ago past KEEP_SESSIONS; the one in view and the one fitting stay."""
        with self.lock:
            loaded = {str(k.session) for k in self.cd._ccg}
            self.recent = [s for s in self.recent if s in loaded] + sorted(loaded - set(self.recent))
            keep = {self.session, self.fitting, *self.recent[-KEEP_SESSIONS:]}
            for k in [k for k in self.cd._ccg if str(k.session) not in keep]:
                self.cd._ccg.pop(k)

    def drop(self, session: str):
        with self.lock:
            self.cache = {k: v for k, v in self.cache.items() if k[1] != session}
            for f in traces_dir(self).glob(f'{session}.*.pkl'):   # its pairs or states changed
                f.unlink()



def traces_dir(p) -> Path:
    return STATE_DIR / p.name / 'cache' / 'traces'


def fits_dir(p) -> Path:
    return STATE_DIR / p.name / 'cache' / 'fits'


def ccg_stamp(p, session: str) -> float:
    """The newest of the session's CCG files: a recompute or rebuilt pointer outdates what was built from them."""
    root = Path(p.cd.save_path) / 'ccg'
    return max(f.stat().st_mtime for f in [*root.glob(f'ccgdata/{session}.*/**/*'), *root.glob(f'pointers/*_{session}.hkl')] if f.is_file())

state: dict = {}


def project(wait: bool = True) -> Project:
    """The open project; *wait*: once its data has loaded, else only its name and state files are there."""
    if 'p' not in state:
        raise HTTPException(409, 'no project open')
    p = state['p']
    if wait:
        p.loaded.wait()
        if p.failed:
            raise HTTPException(500, f'{p.name} failed to open: {p.failed}')
    return p


def state_json(p: Project, name: str) -> Path:
    return STATE_DIR / p.name / f'{name}.json'


def update_state_json(p: Project, name: str, change) -> None:
    """Rewrite one state JSON as ``change(old or None)``, atomically and one writer at a time."""
    path = state_json(p, name)
    with STATE_LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(change(json.loads(path.read_text()) if path.exists() else None)))
        tmp.replace(path)


def _qt_gui_running() -> bool:
    return subprocess.run(['pgrep', '-f', 'run_ccg_gui[.]py'], capture_output=True).returncode == 0   # the GUI script itself, not commands that mention it


def _backup(p: Project):
    """One copy of everything a tag write touches, before this server's first write."""
    dest = STATE_DIR / p.name / 'backups' / time.strftime('%Y%m%d_%H%M%S')
    # rule arrays and legacy custom tags are never written here, and copying them stalls the first edit
    shutil.copytree(p.cd.selections_dir, dest / 'selections', ignore=shutil.ignore_patterns('rule_results', '*.customtags.json'))
    shutil.copy2(p.sd.groups.save_path() + '.json', dest / 'groups.json')
    ng = p.sd.neuron_groups.save_path() + '.json'
    if os.path.isfile(ng):
        shutil.copy2(ng, dest / 'neuron_groups.json')
    p.backed_up = True


def backup_pointers(p: Project, session: str):
    """A copy of *session*'s pointer file before an admit rewrites it."""
    k = next(k for k in p.cd.ptr if str(k.session) == session)
    dest = STATE_DIR / p.name / 'backups' / time.strftime('%Y%m%d_%H%M%S')
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copy2(p.cd.ptr[k].save_path() + '.hkl', dest / f'{session}_pointers.hkl')


def writable(p: Project):
    if _qt_gui_running():
        raise HTTPException(423, 'The Qt GUI is open: close it before editing here.')
    if not p.backed_up:
        _backup(p)
