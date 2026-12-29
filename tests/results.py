"""Record every answer the server gives on a scratch project, before and after moving code; both records must be identical.

    NEUROPY_ROOT=… NEUROPY_DATA=<copy> NEUROMAP_STATE=<empty folder> python tests/results.py record OUT.pkl PROJECT
    python tests/results.py compare BEFORE.pkl AFTER.pkl
"""
import glob
import json
import os
import pickle
import re
import sys
import time


def drop_times(text: str) -> str:
    return re.sub(r'"(saved_at|at|computed_at)": *("[^"]*"|[\d.]+)', r'"\1": 0', text)


def saved_files(project: str) -> dict:
    root = os.path.join(os.environ['NEUROPY_DATA'], f'project_{project}')
    files = [*glob.glob(f'{root}/selections/*.json'), *glob.glob(f'{root}/neurons/*.json'), os.path.join(os.environ['NEUROPY_DATA'], 'groups.json')]
    out = {}
    for path in files:
        with open(path) as f:
            out['file ' + os.path.relpath(path, os.environ['NEUROPY_DATA'])] = json.loads(drop_times(f.read()))
    return out


def record(out: str, project: str) -> None:
    from fastapi.testclient import TestClient
    from server.app import app

    web, answers = TestClient(app), {}

    def ask(method: str, url: str, body=None):
        r = web.request(method, url, json=body)
        got = json.loads(drop_times(r.text)) if 'json' in r.headers.get('content-type', '') else r.content
        answers[f'{len(answers):03d} {method} {url} {json.dumps(body) if body else ""}'] = (r.status_code, got)
        return got

    ask('POST', f'/api/open/{project}')
    names = ask('GET', '/api/sessions')['sessions']
    for s in names:
        ask('GET', f'/api/session/{s}')
        ask('GET', f'/api/layout/{s}/embedding')
        ask('GET', f'/api/themes/{s}')
        ask('GET', f'/api/neuron_values/{s}')
        ask('GET', f'/api/extends/{s}')
        ask('GET', f'/api/segments/{s}')
        for seg in ('all',):
            for norms in ('', 'REF_FRATE,TIME_SECOND'):
                ask('GET', f'/api/segment_links/{s}/{seg}?norms={norms}')
        for unscreened in ('false', 'true'):
            ask('GET', f'/api/traces/{s}?unscreened={unscreened}')
            for part in (f'{res}{kind}' for res in RES for kind in ('', '_acg', '_p', '_pc')):
                ask('GET', f'/api/traces/{s}/{part}.bin?unscreened={unscreened}')
        for method in ('conv', 'tailed', 'global', 'nonsense'):
            for res in RES:
                ask('GET', f'/api/baselines/{s}/{method}/{res}.bin')
    s = names[0]
    data = ask('GET', f'/api/session/{s}')
    pairs = [(l['ref'], l['tgt']) for l in data['links']][:6]
    for n in data['neurons'][:4]:
        ask('GET', f"/api/waveform/{s}/{n['idx']}")
        ask('GET', f"/api/placefield/{s}/{n['id']}")
    for ref, tgt in pairs[:3]:
        ask('GET', f'/api/fit/{s}/{ref}/{tgt}')
    ask('POST', '/api/thin_ccgs', dict(session=s, segment='all', pairs=pairs[:2]))
    for cfg in ({}, dict(states=['sel']), dict(rules=[dict(kind='pair tag', values=['good'])]), dict(ranges=[dict(field='rate', lo=0.5)]), dict(ranges=[dict(field='cs', lo=0)])):
        ask('POST', '/api/pick', cfg)
    ask('GET', '/api/stats/options')
    ask('GET', '/api/stats/saved')

    a, b, c = pairs[0], pairs[1], pairs[2]
    nid = data['neurons'][0]['id']
    for body in (dict(kind='pair', group='good', op='add', members={s: [a, b]}), dict(kind='pair', group='new one', op='add', members={s: [c]}),
                 dict(kind='pair', group='good', op='remove', members={s: [b]}), dict(kind='neuron', group='n1', op='add', members={s: [nid]})):
        ask('POST', '/api/tags', body)
    for pairs_, state in (([a], 'del'), ([b], 'sel'), ([c], 'unsel')):
        ask('POST', '/api/pair_state', dict(session=s, pairs=pairs_, state=state))
    ask('POST', '/api/peak_calls', dict(session=s, ref=a[0], tgt=a[1], calls=[[1.0, True]]))
    ask('GET', '/api/unsaved')
    ask('POST', '/api/save', dict(name='2026'))
    ask('POST', '/api/save', dict(name='kept'))
    ask('POST', '/api/tags', dict(kind='pair', group='bad', op='add', members={s: [b]}))
    ask('POST', '/api/save', dict(name='latest'))
    ask('GET', '/api/snapshots')
    ask('POST', '/api/snapshots/kept/open')
    ask('GET', f'/api/session/{s}')
    answers.update(saved_files(project))
    with open(out, 'wb') as f:
        pickle.dump(answers, f)
    codes = [v[0] for v in answers.values() if isinstance(v, tuple)]
    print(len(answers), 'answers;', {c: codes.count(c) for c in sorted(set(codes))}, f'{time.perf_counter() - START:.0f} s')


def compare(before: str, after: str) -> None:
    with open(before, 'rb') as f, open(after, 'rb') as g:
        a, b = pickle.load(f), pickle.load(g)
    text = lambda v: json.dumps(v, sort_keys=True, default=repr)
    different = [k for k in {**a, **b} if text(a.get(k)) != text(b.get(k))]
    print(f'{len(a)} before, {len(b)} after, {len(different)} different')
    for k in different:
        print('  ', k[:150])
        print('      before', repr(a.get(k))[:300])
        print('      after ', repr(b.get(k))[:300])
    sys.exit(bool(different))


RES = ('lowres', 'highres')
START = time.perf_counter()

if __name__ == '__main__':
    dict(record=record, compare=compare)[sys.argv[1]](*sys.argv[2:])
