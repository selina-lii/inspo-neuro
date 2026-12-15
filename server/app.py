"""FastAPI over one open NeuroPy project; SD/CD stay the only owners of data and IO."""
import base64
import multiprocessing as mp
import os
import pickle
import queue as queue_mod
import re
import time
from pathlib import Path

import numpy as np

from fastapi import Body, FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from neuropy.analyses.ms_connectivity import project_header, projects_on_disk
from neuropy.analyses.jitter_batch import JitterMethod
from neuropy.analyses.pair_methods import pair_method_worker
from neuropy.analyses.ccg_transforms import NormalizeBy
from neuropy.analyses.neurons_dataset import Key
from neuropy.analyses.rate_match import ThinConfig
from neuropy.analyses.utils import is_special_group

from server import views
from server import fits, strength
from server.project import Project, backup_pointers, ccg_stamp, traces_dir, writable, project, state
from server.pick import router as pick_router
from server.stats import router as stats_router
from server.workspaces import router as workspaces_router
from server.plugins import fit_owner, plugins

app = FastAPI(title='neuromap')
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])
app.include_router(stats_router)
app.include_router(pick_router)
app.include_router(fits.router)
app.include_router(strength.router)
for plugin in plugins():
    app.include_router(plugin.router)


@app.middleware('http')
async def log_slow(request, call_next):
    t = time.time()
    response = await call_next(request)
    if time.time() - t > 1:
        print(f'[slow] {time.time() - t:.1f}s {request.url.path}?{request.url.query}', flush=True)
    return response
app.include_router(workspaces_router)


@app.get('/api/projects')
def projects():
    names = projects_on_disk()
    return dict(projects=names, labels={n: project_header(n).display_name for n in names}, open=state['p'].name if 'p' in state else None)


@app.post('/api/projects/{name}/label')
def label_project(name: str, body: dict = Body(...)):
    header = project_header(name)
    header.label = body['label'].strip() or None
    header.save()
    return dict(label=header.display_name)


@app.post('/api/open/{name}')
def open_(name: str, discard: bool = False):
    if 'p' in state and state['p'].unsaved and not discard:
        raise HTTPException(409, f"{state['p'].unsaved} unsaved edit(s) in {state['p'].name}: save them first, or open again to discard them.")
    old = state.pop('p', None)
    if old is not None:   # its fit thread must stop before another project loads
        fits.stop(old)
    if name not in projects_on_disk():
        raise HTTPException(404, f'no project {name!r}')
    state['p'] = Project(name)
    return dict(name=name)


@app.get('/api/sessions')
def sessions():
    p = project()
    meta = {name: dict(hotkey=g.hotkey, color=getattr(g, 'ui_color', ''), notes=g.notes) for name, g in p.sd.groups.registry.items()}
    return dict(name=p.name, sessions=sorted(map(str, p.cd.sessions)), group_meta=meta,
                pair_groups=sorted(p.sd.groups.registry), neuron_groups=sorted(p.sd.neuron_groups.registry))


@app.get('/api/session/{session}')
def session(session: str):
    return _session_data(project(), session)


def _session_data(p, session: str) -> dict:
    neurons = p.cached(('neurons', session), lambda: views.neuron_table(p.nd, p.cd, p.sd, session))
    links = p.cached(('links', session), lambda: views.pair_links(p.cd, p.sd, session))
    summaries = fits.summaries(p, session)
    for l in links:
        l['fit'] = summaries.get((l['ref'], l['tgt']))
    return dict(neurons=neurons, links=links, shanks=p.cached(('shanks', session), lambda: views.shanks(p.nd, p.cd, session)))


@app.get('/api/layout/{session}/embedding')
def embedding(session: str, seed: int = 0, dims: int = 3):
    p = project()
    neurons = p.cached(('neurons', session), lambda: views.neuron_table(p.nd, p.cd, p.sd, session))
    links = p.cached(('links', session), lambda: views.pair_links(p.cd, p.sd, session))
    xy = p.cached(('embedding', session, seed, dims), lambda: views.embedding(p.cd, neurons, links, session, seed, dims))
    return dict(xy=xy.round(3).tolist())


TRACES_KEPT = 12   # (session, segment)s whose bulk traces stay cached, as the client holds them


def _disk_traces(p: Project, session: str, segment: str, unscreened: bool) -> tuple:
    """Built traces kept on disk: a session the server let go comes back as a file read, not a CCG load."""
    path = traces_dir(p) / f'{session}.{segment}.{int(unscreened)}.pkl'
    stamp = ccg_stamp(p, session)
    if path.exists():
        saved_stamp, out = pickle.loads(path.read_bytes())
        if saved_stamp == stamp:
            return out
    p.session = session
    out = views.session_traces(p.cd, session, segment, unscreened)
    p.release_others()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.with_suffix('.tmp').write_bytes(pickle.dumps((stamp, out)))
    path.with_suffix('.tmp').replace(path)
    return out


def _traces(session: str, segment: str, unscreened: bool) -> tuple:
    p = project()
    with p.lock:
        out = p.cached(('traces', session, segment, unscreened), lambda: _disk_traces(p, session, segment, unscreened))
        held = [k for k in p.cache if k[0] == 'traces']
        for k in held[:-TRACES_KEPT]:
            p.cache.pop(k)
        return out


@app.get('/api/traces/{session}')
def traces(session: str, segment: str = 'all', unscreened: bool = False):
    return _traces(session, segment, unscreened)[0]


@app.get('/api/traces/{session}/{res}.bin')
def traces_bin(session: str, res: str, segment: str = 'all', unscreened: bool = False):
    """Raw little-endian float32 rows, read straight into a Float32Array."""
    return Response(_traces(session, segment, unscreened)[1][res], media_type='application/octet-stream')


BASELINE_METHODS = ('conv', 'tailed', 'global', 'jitter')   # the Qt panel's own baseline methods; modules serve the rest


@app.get('/api/baselines/{session}/{method}/{res}.bin')
def baselines_bin(session: str, method: str, res: str, segment: str = 'all', unscreened: bool = False):
    """Every pair's baseline under *method*, float32 rows in the traces' order."""
    p = project()
    owner = fit_owner(p.cd, method)
    if method not in BASELINE_METHODS and owner is None:
        raise HTTPException(404, f'no baseline method {method}')
    with p.lock:
        stamp = None if owner is None else p.cd.fits(owner.store(method)).stamp(session)
        out = p.cached_at(('baselines', session, method, segment, unscreened), stamp,
                          lambda: views.session_baselines(p.cd, session, method, segment, unscreened))
    return Response(out[res], media_type='application/octet-stream')


@app.get('/api/fit/{session}/{ref}/{tgt}')
def fit(session: str, ref: int, tgt: int, segment: str = 'all'):
    p = project()
    if not any((ref, tgt) in p.cd.ptr[k].pair_set for k in views.session_keys(p.cd, session)):
        raise HTTPException(404, f'{session} has no pair {ref}→{tgt}')
    return fits.detail(p, session, ref, tgt, segment)


class TagEdit(BaseModel):
    kind: str            # 'pair' | 'neuron'
    group: str
    op: str              # 'add' | 'remove'
    members: dict        # session -> [[ref, tgt]] pair positions, or [neuron_id]


@app.post('/api/tags')
def tags(edit: TagEdit):
    p = project()
    with p.lock:
        for sess, members in edit.members.items():
            if edit.kind == 'pair':
                for ref, tgt in members:
                    key = views.key_for_pair(p.cd, sess, ref, tgt)
                    bucket = p.sd.get_selection_by_session(key).selections[key.ptr()]
                    if edit.op == 'add':
                        p.sd.groups.add_to_group(edit.group, sess, (ref, tgt))
                        if (ref, tgt) not in bucket.selected and (ref, tgt) not in bucket.deleted:
                            bucket.set_pair_state((ref, tgt), 'sel')
                    else:
                        p.sd.groups.discard_from_group(edit.group, sess, (ref, tgt))
            else:
                for nid in members:
                    key = Key(session=sess, ref=int(nid))
                    (p.sd.neuron_groups.add_member if edit.op == 'add' else p.sd.neuron_groups.discard_member)(edit.group, key)
            p.drop(sess)
        p.unsaved += 1   # one edit however many sessions it spans
    return {sess: _session_data(p, sess) for sess in edit.members}


class Images(BaseModel):
    images: dict[str, str]   # file stem -> base64 PNG


@app.post('/api/images')
def save_images(body: Images):
    """Cards exported from the viewer, into the project's own folder."""
    folder = Path(project().cd.save_path) / 'images'
    folder.mkdir(exist_ok=True)
    for stem, png in body.images.items():
        (folder / f'{Path(stem).name}.png').write_bytes(base64.b64decode(png))
    return dict(folder=str(folder.resolve()))


@app.get('/api/unsaved')
def unsaved():
    return dict(unsaved=project().unsaved)


class SaveAs(BaseModel):
    name: str


DATE_ONLY = re.compile(r'[\d_\-:. T]+')


@app.get('/api/snapshots')
def snapshots():
    p = project()
    return dict(snapshots=[dict(name=n, sessions=s) for n, s in sorted(p.sd.snapshots().items())])


@app.post('/api/snapshots/{name}/open')
def open_snapshot(name: str, discard: bool = False):
    """A named snapshot's tags and pair states in memory, in place of latest; nothing is written."""
    p = project()
    if p.unsaved and not discard:
        raise HTTPException(409, f'{p.unsaved} unsaved edit(s): save them first, or open again to discard them.')
    with p.lock:
        p.sd.load_snapshot(name)
        p.tags = views.load_tags(p.cd, p.sd)
        p.unsaved = 0
        p.cache = {k: v for k, v in p.cache.items() if k[0] not in ('links', 'neurons')}
    return dict(unsaved=0)


@app.post('/api/save')
def save(body: SaveAs):
    """Edits stay in memory until the viewer saves them, to latest or a named snapshot."""
    name = body.name.strip()
    name = 'latest' if name.lower() == 'latest' else name
    if not name or DATE_ONLY.fullmatch(name):
        raise HTTPException(400, 'Name the save: "latest" or a name, not a date alone.')
    p = project()
    with p.lock:
        if name == 'latest':   # a named snapshot is a file the Qt GUI never writes
            writable(p)
        p.sd.save_snapshot(name)
        p.unsaved = 0
        p.cache = {k: v for k, v in p.cache.items() if k[0] not in ('links', 'neurons')}   # a save promotes tagged pairs to selected
    return dict(unsaved=0)


@app.get('/api/segments/{session}')
def segments(session: str):
    p = project()
    return p.cached(('segments', session), lambda: views.segments(p.nd, p.cd, session))


@app.get('/api/segment_links/{session}/{segment}')
def segment_links(session: str, segment: str, norms: str = ''):
    """*norms* (comma-separated NormalizeBy names) apply to the CS as the Qt GUI's do; the excess strength is scale-free."""
    p = project()
    active = [n for n in NormalizeBy if n.name in norms.split(',')]
    return p.cached(('seglinks', session, segment, norms), lambda: views.segment_links(p.cd, p.sd, session, segment, active))


@app.get('/api/neuron_values/{session}')
def neuron_values(session: str):
    p = project()
    return p.cached(('nvalues', session), lambda: views.neuron_values(p.nd, p.cd, p.sd, p.tags, session))


@app.get('/api/placefield/{session}/{nid}')
def placefield(session: str, nid: int):
    p = project()
    return views.placefield(p.curves, session, nid)


class PairState(BaseModel):
    session: str
    pairs: list     # [[ref, tgt]] pair positions
    state: str      # 'sel' | 'unsel' | 'del'


@app.post('/api/pair_state')
def pair_state(edit: PairState):
    """Move pairs between selected, unselected and deleted, as the Qt lists do."""
    p = project()
    with p.lock:
        if edit.state == 'unsel':   # a save promotes tagged pairs back to selected, so the move would silently undo
            tagged = [(r, t) for r, t in edit.pairs if any(not is_special_group(g) for g in p.sd.groups.groups_for_pair(edit.session, r, t))]
            if tagged:
                raise HTTPException(409, f'{len(tagged)} of these pairs carry a group, and tagged pairs stay selected: untag them first.')
        for ref, tgt in edit.pairs:
            key = views.key_for_pair(p.cd, edit.session, ref, tgt)
            p.sd.get_selection_by_session(key).selections[key.ptr()].set_pair_state((ref, tgt), edit.state)
        p.unsaved += 1
        p.drop(edit.session)
    return session(edit.session)


class Admit(BaseModel):
    session: str
    pairs: list     # [[ref, tgt]] unscreened pair positions


@app.post('/api/admit')
def admit(edit: Admit):
    """Hand-pick unscreened pairs onto their pointers, as the Qt admit does: they join the available pairs."""
    p = project()
    with p.lock:
        writable(p)
        backup_pointers(p, edit.session)
        for k in views.session_keys(p.cd, edit.session):
            mine = [(r, t) for r, t in edit.pairs if (r, t) in p.cd.type_pairs(k)]
            if mine:
                p.cd.pick_pairs(k, mine)
        p.drop(edit.session)
    return session(edit.session)


class PeakCalls(BaseModel):
    session: str
    ref: int
    tgt: int
    calls: list     # [[center_ms, certain]]


@app.post('/api/peak_calls')
def peak_calls(edit: PeakCalls):
    """Hand calls on a pair's fitted peaks, the same store the Qt 'mark peaks' chip writes."""
    p = project()
    with p.lock:
        key = views.key_for_pair(p.cd, edit.session, edit.ref, edit.tgt)
        p.sd.set_peak_calls(key, (edit.ref, edit.tgt), [(float(c), bool(s)) for c, s in edit.calls])
        p.unsaved += 1
        return fits.refit(p, edit.session, edit.ref, edit.tgt)


class PeakLabel(BaseModel):
    session: str
    ref: int
    tgt: int
    mark: list | None   # [center_ms, edge_ms]; None clears it


class ThinRequest(BaseModel):
    session: str
    segment: str
    res: str = 'lowres'
    pairs: list   # [[ref, tgt], ...]
    mode: str = 'pre'
    among: list = []
    burst_ms: float = 0.0
    seed: int = 0


@app.post('/api/thin_ccgs')
def thin_ccgs(req: ThinRequest):
    """One thinned draw of each pair's CCG in *segment*: per pair its CCG row then its baseline row, float32."""
    p = project()
    cfg = ThinConfig(req.mode, tuple(req.among), req.burst_ms, seed=req.seed)
    pairs = [(int(r), int(t)) for r, t in req.pairs]
    return Response(p.cached(('thin', req.session, req.segment, req.res, tuple(pairs), cfg),
                             lambda: views.thin_rows(p.cd, p.sd, req.session, req.segment, req.res, pairs, cfg)),
                    media_type='application/octet-stream')


@app.post('/api/peak_label')
def peak_label(edit: PeakLabel):
    """A pair's hand-set peak, the same store the Qt 'label peak' chip writes."""
    p = project()
    with p.lock:
        key = views.key_for_pair(p.cd, edit.session, edit.ref, edit.tgt)
        if edit.mark is None:
            p.sd.clear_peak_label(key, (edit.ref, edit.tgt))
        else:
            p.sd.set_peak_label(key, (edit.ref, edit.tgt), *map(float, edit.mark))
        p.unsaved += 1
        return fits.refit(p, edit.session, edit.ref, edit.tgt)


@app.get('/api/waveform/{session}/{idx}')
def waveform(session: str, idx: int):
    p = project()
    with p.lock:
        return views.waveform(p.nd, p.cd, session, idx)


SPAWN = mp.get_context('spawn')


def _jitter_list(j) -> dict:
    out = {}
    for k, v in j.items():
        if hasattr(v, 'tolist'):
            out[k] = np.asarray(v, dtype=float).round(5).tolist()
        elif isinstance(v, dict):
            out[k] = {str(q): np.asarray(b, dtype=float).round(5).tolist() for q, b in v.items()}
        else:
            out[k] = v
    return out


@app.post('/api/jitter/{session}/{ref}/{tgt}')
def start_jitter(session: str, ref: int, tgt: int, res: str = 'lowres', njitter: int = 500):
    """Whole-session jitter for one pair, run in its own process as the Qt panel does."""
    p = project()
    job_key = (session, ref, tgt, res)
    busy = [k for k, j in p.jitter.items() if j['result'] is None and j['proc'].is_alive()]
    if job_key not in p.jitter and busy:   # each job copies the session into a process: one at a time
        raise HTTPException(429, f'jitter is still running for pair {busy[0][1]}→{busy[0][2]}; try again when it finishes')
    if job_key not in p.jitter:
        with p.lock:
            key = views.key_for_pair(p.cd, session, ref, tgt)
            d = p.cd.ccg_for(key.change(resolution=res))
            neurons = p.nd.neurons_for(key.nd())
            bin_s = d.conf.duration / (d.ccg.shape[-1] - 1)
            q = SPAWN.Queue()
            proc = SPAWN.Process(target=pair_method_worker, daemon=True, args=(q, JitterMethod, dict(
                key=key, neurons=neurons, ccg_data=d, edge_times=None, ref=ref, tgt=tgt, njitter=njitter, bin_size_eff=bin_s, ccg_conf=p.cd.conf)))
            proc.start()
        p.jitter[job_key] = dict(proc=proc, queue=q, result=None)
    return jitter_status(session, ref, tgt, res)


@app.get('/api/jitter/{session}/{ref}/{tgt}')
def jitter_status(session: str, ref: int, tgt: int, res: str = 'lowres'):
    p = project()
    job = p.jitter.get((session, ref, tgt, res))
    if job is None:
        return dict(status='none')
    if job['result'] is None:
        try:
            job['result'] = job['queue'].get_nowait()
        except queue_mod.Empty:
            if job['proc'].is_alive():
                return dict(status='running')
            job['result'] = {'error': 'jitter worker exited without a result'}
    r = job['result']
    return dict(status='error', error=r['error']) if r.get('error') else dict(status='done', result=_jitter_list(r))


@app.get('/api/themes/{session}')
def themes(session: str):
    p = project()
    return p.cached(('themes', session), lambda: views.themes(p.nd, p.cd, session))


@app.get('/api/extends/{session}')
def extends(session: str):
    p = project()
    return dict(units=views.extends(p.cd, session))


def _extend_traces(session: str, name: str, window_ms: float, bin_ms: float, segment: str) -> tuple:
    p = project()
    with p.lock:
        return p.cached(('extend_traces', session, name, window_ms, bin_ms, segment), lambda: views.extend_traces(p.cd, session, name, window_ms, bin_ms, segment))


@app.get('/api/extend_traces/{session}')
def extend_traces(session: str, name: str, window_ms: float, bin_ms: float, segment: str = 'all'):
    return _extend_traces(session, name, window_ms, bin_ms, segment)[0]


@app.get('/api/extend_rows/{session}')
def extend_rows(session: str, name: str, window_ms: float, bin_ms: float, segment: str = 'all'):
    return Response(_extend_traces(session, name, window_ms, bin_ms, segment)[1], media_type='application/octet-stream')
