"""Peak fits as stored data: one block per (session, segment) on disk; a load only reads them, a job queue fits the missing."""
import json
import pickle
import threading
import time
from pathlib import Path

from fastapi import APIRouter, Response
from pydantic import BaseModel

from neuropy.utils.data_storage_util import atomic_path

from server import views
from server.plugins import plugins
from server.project import Project, ccg_stamp, fits_dir, project

router = APIRouter()

def compute(p: Project, session: str, ref: int, tgt: int, segment: str) -> dict:
    key = views.key_for_pair(p.cd, session, ref, tgt)
    out = views.fit_detail(views.pair_fit(p.cd, p.sd, key, ref, tgt, segment)) | dict(hand_label=views.hand_label(p.cd, p.sd, key, ref, tgt, segment))
    for plugin in plugins():
        out |= plugin.pair_detail(p, key, ref, tgt)
    return out


def _path(p: Project, session: str, segment: str):
    return fits_dir(p) / f'{session}.{segment}.pkl'


def read(p: Project, session: str, segment: str) -> dict | None:
    """The stored block, or None when there is none or the CCGs it was fitted on have changed."""
    path = _path(p, session, segment)
    if not path.exists():
        return None
    stamp, block = pickle.loads(path.read_bytes())
    return block if stamp == ccg_stamp(p, session) else None


def _write(p: Project, session: str, segment: str, block: dict):
    path = _path(p, session, segment)
    with atomic_path(path) as tmp:
        Path(tmp).write_bytes(pickle.dumps((ccg_stamp(p, session), block)))


def _pairs(p: Project, session: str) -> list:
    with p.lock:
        return [pair for _, ps in views._session_pairs(p.cd, session, False) for pair in ps]


def detail(p: Project, session: str, ref: int, tgt: int, segment: str = 'all') -> dict:
    """One pair's fit: its stored one, else fitted now; one pair is quick."""
    block = read(p, session, segment)
    if block is not None and (ref, tgt) in block:
        return block[(ref, tgt)]
    with p.lock:
        return compute(p, session, ref, tgt, segment)


def refit(p: Project, session: str, ref: int, tgt: int) -> dict:
    """After a hand edit: the pair fitted anew, in every stored block of its session."""
    for path in fits_dir(p).glob(f'{session}.*.pkl'):
        segment = path.name[len(session) + 1:-4]
        block = read(p, session, segment)
        if block is not None and (ref, tgt) in block:
            block[(ref, tgt)] = compute(p, session, ref, tgt, segment)
            _write(p, session, segment, block)
    return compute(p, session, ref, tgt, 'all')


def summaries(p: Project, session: str) -> dict:
    """{(ref, tgt): summary} from the stored whole-session block; empty until it is fitted."""
    block = read(p, session, 'all') or {}
    return {pair: {k: v for k, v in d.items() if k not in ('lags', 'curve', 'peaks', 'hand_label')} for pair, d in block.items()}


def _build(p: Project, session: str, segment: str):
    pairs = _pairs(p, session)
    p.fit_progress = [0, len(pairs)]
    t0, block = time.time(), {}
    for ref, tgt in pairs:
        with p.lock:
            block[(ref, tgt)] = compute(p, session, ref, tgt, segment)
        p.fit_progress[0] += 1
        time.sleep(0.002)   # a released lock goes straight back to this loop unless it pauses: requests waiting on it go first
    _write(p, session, segment, block)
    p.fit_rate = (time.time() - t0) / max(len(pairs), 1)


def _work(p: Project):
    while p.fit_jobs:
        session, segment = p.fit_jobs[0]
        p.fitting = session
        _build(p, session, segment)
        p.fit_jobs.pop(0)
        p.fitting = None
        p.release_others()


def stop(p: Project):
    """Before another project opens: the job under way finishes, the rest are dropped."""
    del p.fit_jobs[1:]
    if p.fit_worker:
        p.fit_worker.join()


class Blocks(BaseModel):
    blocks: list   # [[session, segment]]


@router.get('/api/fit_block/{session}')
def fit_block(session: str, segment: str = 'all'):
    """Every screened pair's stored fit in *segment*, keyed "ref-tgt"; null when the block isn't stored."""
    block = read(project(), session, segment)
    return Response('null' if block is None else json.dumps({f'{r}-{t}': f for (r, t), f in block.items()}), media_type='application/json')


@router.post('/api/fits/missing')
def missing(req: Blocks):
    """Of *blocks*, those neither stored nor queued, each with its pair count and the seconds it would take."""
    p = project()
    out = []
    for session, segment in req.blocks:
        if (session, segment) not in p.fit_jobs and read(p, session, segment) is None:
            n = len(_pairs(p, session))
            out.append(dict(session=session, segment=segment, pairs=n, seconds=round(n * p.fit_rate)))
    return out


@router.post('/api/fits/compute')
def compute_blocks(req: Blocks):
    p = project()
    for session, segment in req.blocks:
        if (session, segment) not in p.fit_jobs:
            p.fit_jobs.append((session, segment))
    if p.fit_jobs and not (p.fit_worker and p.fit_worker.is_alive()):
        p.fit_worker = threading.Thread(target=_work, args=(p,), daemon=True)
        p.fit_worker.start()
    return jobs()


@router.get('/api/fits/jobs')
def jobs():
    """The blocks queued, the first one fitting, and how far it has got."""
    p = project()
    return dict(queued=[list(j) for j in p.fit_jobs], progress=p.fit_progress if p.fit_jobs else None)


@router.get('/api/fits/{session}')
def session_fits(session: str):
    """The stored whole-session fit summaries, as the links carry them."""
    return [dict(ref=r, tgt=t, **f) for (r, t), f in summaries(project(), session).items()]
