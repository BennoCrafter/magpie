"""TMDB: title search, season counts and episode names, cached for an hour."""

import re
import time
import urllib.error
import urllib.parse
from typing import Any

from magpie import plugins
from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.services.base import Service

_cache = {}


@register
class Tmdb(Service):
    name = "tmdb"
    label = "TMDB"
    description = "Knows the right title, year and seasons of every download."
    section = "matching"
    connection = True
    options = (
        Option(
            "key",
            "API key",
            "",
            "Free at themoviedb.org → Settings → API. Without a key, magpie can't tell what a download is.",
            env="TMDB_KEY",
            secret=True,
        ),
        Option(
            "cache_minutes",
            "Remember answers (min)",
            60,
            "How long magpie keeps TMDB's answers instead of asking again.",
            min=0,
            more=True,
        ),
    )

    def test(self) -> str:
        get("configuration", key=self.opt("key"))
        return "TMDB answered: the key works"


def fetch(path: str, key: str | None = None, **params: object) -> Any:
    """Straight from TMDB, not kept in memory."""
    return request(_url(path, key, params), timeout=15)


def _url(path: str, key: str | None, params: dict) -> str:
    tmdb = plugins.get("service", "tmdb")
    if not (key := key or tmdb.opt("key")):
        raise RuntimeError("no TMDB API key: Settings → Connections → TMDB")
    return f"https://api.themoviedb.org/3/{path}?" + urllib.parse.urlencode({"api_key": key, **params})


def get(path: str, key: str | None = None, **params: object) -> Any:
    url = _url(path, key, params)
    hit = _cache.get(url)
    if hit and hit[0] > time.time():
        return hit[1]
    data = request(url, timeout=15)
    _cache[url] = (time.time() + plugins.get("service", "tmdb").opt("cache_minutes") * 60, data)
    return data


def _title(r: dict, kind: str) -> dict:
    date = r.get("first_air_date") or r.get("release_date") or ""
    return {
        "kind": kind,
        "id": r["id"],
        "title": r.get("name") or r.get("title"),
        "original": r.get("original_name") or r.get("original_title") or "",
        "year": int(date[:4]) if date[:4].isdigit() else None,
        "popularity": r.get("popularity") or 0,
        "poster": r.get("poster_path"),
    }


def search(kind: str, query: str, year: int | None = None) -> list[dict]:
    """kind: tv, movie or multi. Results as {kind, id, title, original, year, popularity, poster}."""
    params = {"query": query}
    if year:
        params["first_air_date_year" if kind == "tv" else "year"] = year
    results = get(f"search/{kind}", **params).get("results", [])
    return [
        _title(r, r.get("media_type", kind)) for r in results if r.get("media_type", kind) in ("tv", "movie")
    ]


def details(kind: str, tmdb_id: int) -> dict:
    return _title(get(f"{kind}/{tmdb_id}"), kind)


def titles(kind: str, tmdb_id: int) -> dict[str, str]:
    """The title by language: {"en": "The Shawshank Redemption", "de": "Die Verurteilten", "original": ...}."""
    r = get(f"{kind}/{tmdb_id}", append_to_response="translations")
    t = _title(r, kind)
    out = {"en": t["title"], "original": t["original"] or t["title"]}
    # the country of the language first: de-DE over de-AT
    found = sorted(
        r.get("translations", {}).get("translations", []),
        key=lambda x: x["iso_3166_1"].lower() != x["iso_639_1"],
    )
    for x in found:
        if name := x["data"].get("title") or x["data"].get("name"):
            out.setdefault(x["iso_639_1"], name)
    return out


def seasons(tv_id: int) -> int:
    return get(f"tv/{tv_id}").get("number_of_seasons") or 0


def episodes(tv_id: int, season: int) -> dict[int, str]:
    """The season's episode names by number, without TMDB's stand-ins ("Episode 5"); {} for a season it lacks."""
    try:
        found = get(f"tv/{tv_id}/season/{season}").get("episodes", [])
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return {}
        raise
    return {
        e["episode_number"]: e["name"]
        for e in found
        if e.get("name") and not re.fullmatch(r"Episode \d+", e["name"])
    }
