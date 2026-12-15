"""Which connection-strength methods a batch of sessions and segments has, counted pair by pair."""
from fastapi import APIRouter
from pydantic import BaseModel

from server.plugins import plugins
from server.project import project

router = APIRouter()

COMPUTED = ('conv', 'tailed', 'global')   # measured from the CCGs themselves: whatever has CCGs has these


class Batch(BaseModel):
    pairs: list      # ["session|ref|tgt"]
    segments: list


@router.post('/api/cs_available')
def cs_available(batch: Batch):
    """Per method, how many of the batch's (pair, segment)s it holds a result for."""
    p = project()
    pairs = [(s, int(r), int(t)) for s, r, t in (k.split('|') for k in batch.pairs)]
    total = len(pairs) * len(batch.segments)
    with p.lock:
        out = [dict(method=m, have=total, total=total) for m in COMPUTED]
        for tag, store in (m for pl in plugins() if pl.fit_methods is not None for m in pl.fit_methods.available(p.cd)):
            have = sum(store.get(s, r, t, seg) is not None for s, r, t in pairs for seg in batch.segments)
            out.append(dict(method=tag, have=have, total=total))
    return out
