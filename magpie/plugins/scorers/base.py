from magpie.models import Query, Release
from magpie.plugins.core import Plugin


class Scorer(Plugin):
    """Points for "Best match"; a release's score is the sum over the scorers that are on."""

    kind = "scorer"
    section = "search"
    switchable = True

    def score(self, release: Release, query: Query) -> float:
        raise NotImplementedError
