"""Points for where a release comes from: a BluRay or WEB-DL beats a WEBRip (re-encoded from a stream), a CAM sinks."""

from magpie.models import Query, Release
from magpie.plugins.core import Option, register
from magpie.plugins.scorers.base import Scorer

POINTS = {"Remux": 12.0, "BluRay": 10.0, "WEB-DL": 8.0, "WEBRip": 3.0, "HDTV": 0.0, "DVD": -4.0, "CAM": -40.0}


@register
class Source(Scorer):
    name = "source"
    label = "Source quality"
    description = (
        "Points by source, read from the release name. For scale: a matching season pack gets 60, each doubling of "
        "seeders 3, so these mostly decide between otherwise similar releases."
    )
    options = tuple(Option(src, src, points, more=src in ("HDTV", "DVD")) for src, points in POINTS.items())

    def score(self, release: Release, query: Query) -> float:
        source = release.meta.get("source")
        return self.opt(source) if source in POINTS else 0
