"""Modules installed beside neuromap, found through the 'neuromap.plugins' entry point; core reads their hooks, never their names."""
from functools import cache
from importlib.metadata import entry_points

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


@cache
def plugins() -> tuple:
    return tuple(ep.load() for ep in sorted(entry_points(group='neuromap.plugins'), key=lambda ep: ep.name))


def fit_owner(cd, method: str) -> FitMethods | None:
    return next((m for p in plugins() if (m := p.fit_methods) is not None and m.owns(cd, method)), None)
