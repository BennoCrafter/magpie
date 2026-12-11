"""What a release is, read once by guessit (the same parser the download uses): title, year, season and episodes,
plus resolution, codec, HDR, source and group in the labels the badges and filters use."""

from guessit import guessit

from magpie.naming.identify import scope_fields
from magpie.plugins.core import register
from magpie.plugins.recognizers.base import Recognizer

CODECS = {"H.265": "x265", "H.264": "x264", "AV1": "AV1"}
CAM = {"Camera", "HD Camera", "Telesync", "HD Telesync"}


@register
class Guessit(Recognizer):
    name = "guessit"
    label = "Title, season and quality (guessit)"
    description = (
        "Reads title, year, season and episodes, and resolution, codec, HDR, source and release group from a release "
        "name. Needed for the season filter, Best match, the Quality and Codec filters and the badges."
    )

    def recognize(self, title: str) -> dict:
        p = guessit(title)
        r = scope_fields(p)
        other = p.get("other") or []
        other = other if isinstance(other, list) else [other]
        codec = str(p.get("video_codec") or "")
        return {
            **r,
            "scope": scope_label(r["seasons"], r["episodes"], r["kind"]),
            "res": str(p.get("screen_size") or ""),
            "codec": CODECS.get(codec, codec),
            "hdr": "DV"
            if "Dolby Vision" in other
            else "HDR"
            if any(o.startswith("HDR") for o in other)
            else "",
            "source": source(str(p.get("source") or ""), other),
            "group": str(p.get("release_group") or ""),
        }


def source(name: str, other: list[str]) -> str:
    """guessit's source in the names the Source scorer and the badges use."""
    if name == "Blu-ray":
        return "Remux" if "Remux" in other else "BluRay"
    if name == "Web":
        return "WEBRip" if "Rip" in other else "WEB-DL"
    return "CAM" if name in CAM else name


def scope_label(seasons: list[int], episodes: list[int], kind: str) -> str:
    """ "Season 6", "S06 · E03", "S04 · E1–24", "Seasons 1–5"."""
    s, e = seasons, episodes
    if len(s) > 1:
        return f"Seasons {min(s)}–{max(s)}"
    if len(s) == 1 and len(e) > 1:
        return f"S{s[0]:02d} · E{min(e)}–{max(e)}"
    if len(s) == 1 and len(e) == 1:
        return f"S{s[0]:02d} · E{e[0]:02d}"
    if len(s) == 1:
        return f"Season {s[0]}"
    if e:
        return f"E{e[0]:02d}"
    return "Movie" if kind == "movie" else ""
