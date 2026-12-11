import math

from magpie.models import Query, Release
from magpie.plugins.core import Option, register
from magpie.plugins.scorers.base import Scorer


@register
class Health(Scorer):
    name = "health"
    label = "Seeders"
    description = "Releases with seeders download; dead ones (0 seeders) always end up last."
    options = (
        Option(
            "alive", "Alive bonus", 1000.0, "Any seeder at all: keeps dead torrents below every live one."
        ),
        Option(
            "per_doubling", "Per doubling of seeders", 3.0, "10 seeders get about 10 points, 1000 about 30."
        ),
    )

    def score(self, release: Release, query: Query) -> float:
        alive = self.opt("alive") if release.seeders > 0 else 0
        return alive + self.opt("per_doubling") * math.log2(release.seeders + 1)
