"""Modules beside neuromap: those plugins.json lists from their repos, and any installed with a 'neuromap.plugins' entry point; core reads their hooks, never their names."""
import json
from functools import cache
from importlib import import_module
from importlib.metadata import entry_points
from pathlib import Path

from fastapi import APIRouter


class FitMethods:
    """Baseline methods a module serves from its fit stores."""

    def owns(self, cd, method: str) -> bool:
        raise NotImplementedError

    def store(self, method: str) -> str:
        """The fit store *method* reads, whose stamp keys its cache."""
        raise NotImplementedError

    def rows(self, cd, session: str, method: str, segment: str, pairs: list, ccg, bin_s: float):
        """One row per pair on *ccg*'s bins (or a one-value row for a verdict); NaN where a pair has no fit."""
        raise NotImplementedError

    def available(self, cd) -> list:
        """``[(method, FitStore)]``: each method a batch can count stored results of."""
        return []

    def display(self, method: str) -> dict:
        """The DisplayConfig fields the stats backend reads *method* through."""
        raise NotImplementedError


class ServerPlugin:
    """One module's server contributions; every hook is empty by default."""

    router = APIRouter()   # its routes; empty by default
    fit_methods: FitMethods | None = None

    def pair_detail(self, p, key, ref: int, tgt: int) -> dict:
        """Fields it adds to a pair's peak-fit detail."""
        return {}


LISTED = Path(__file__).resolve().parent.parent / 'plugins.json'


def load(target: str):
    module, attr = target.split(':')
    return getattr(import_module(module), attr)


@cache
def plugins() -> tuple:
    # keyed by target: a module both listed and installed registers once
    found = {ep.value: ep for ep in sorted(entry_points(group='neuromap.plugins'), key=lambda ep: ep.name)}
    found |= {m['server']: m['server'] for m in json.loads(LISTED.read_text(encoding='utf-8')).values() if 'server' in m}
    return tuple(load(t) for t in found)


def fit_owner(cd, method: str) -> FitMethods | None:
    return next((m for p in plugins() if (m := p.fit_methods) is not None and m.owns(cd, method)), None)
