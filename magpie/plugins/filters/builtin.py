"""Rows of choices above the results; the browser applies them to Release.meta."""

from magpie import app, plugins
from magpie.plugins.core import register
from magpie.plugins.filters.base import Filter
from magpie.plugins.scorers.source import POINTS


@register
class Resolution(Filter):
    name = "resolution"
    label = "Quality"
    description = "Resolution read from the release name."
    field = "res"

    def choices(self) -> list[tuple[str, str]]:
        return [("2160p", "4K"), ("1080p", "1080p"), ("720p", "720p")]


@register
class Language(Filter):
    name = "language"
    label = "Audio"
    description = "Audio language; a multi-language release counts for every language."
    field = "audio"
    always = ("MULTI",)  # a multi-language release has every language
    from_results = True

    def choices(self) -> list[tuple[str, str]]:
        codes = plugins.get("recognizer", "languages").opt("languages")
        return [(c, c) for c in sorted(codes) if c not in self.always]


@register
class Codec(Filter):
    name = "codec"
    label = "Codec"
    description = "x265 files are smaller at the same quality; some old players only play x264."
    field = "codec"

    def choices(self) -> list[tuple[str, str]]:
        return [("x265", "x265"), ("x264", "x264")]


@register
class Source(Filter):
    name = "source"
    label = "Source"
    description = "Where the release comes from, best first: a WEBRip is re-encoded from a stream, a CAM filmed in a cinema."
    field = "source"

    def choices(self) -> list[tuple[str, str]]:
        return [(s, s) for s in POINTS]


def custom() -> list[dict]:
    """Settings' own word filters as filter definitions: one switch each, matched against the release name."""
    return [
        {
            "key": f"custom-{i}",
            "label": f["name"],
            "field": "title",
            "words": f["words"],
            "hide": f["hide"],
            "choices": [["on", f["name"]]],
            "always": [],
            "from_results": False,
        }
        for i, f in enumerate(app.settings.get()["custom_filters"])
    ]
