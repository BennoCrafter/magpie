from magpie.models import Query, Release
from magpie.plugins.core import Option, register
from magpie.plugins.scorers.base import Scorer


@register
class Scope(Scorer):
    name = "scope"
    label = "Covers the season or episode asked for"
    description = '"show s9" prefers the season pack, "show s9e2" that episode.'
    options = (
        Option(
            "exact",
            "Season pack or asked episode",
            60.0,
            'For "show s9" the S09 pack, for "show s9e2" that episode.',
        ),
        Option("multi", "Multi-season pack", 20.0, "A pack with several seasons, including the asked one."),
    )

    def score(self, release: Release, query: Query) -> float:
        want, seasons, eps = (
            query.wanted,
            release.meta.get("seasons") or [],
            release.meta.get("episodes") or [],
        )
        if not want or want.season not in seasons:
            return 0
        if want.episode is not None:
            return self.opt("exact") if want.episode in eps else 0
        if eps:
            return 0
        return self.opt("exact") if len(seasons) == 1 else self.opt("multi")
