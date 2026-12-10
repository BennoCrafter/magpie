"""TMDB: title search and season counts, cached for an hour."""

import os
import time
import urllib.parse
from typing import Any

from services.http import request

KEY = os.environ.get("TMDB_KEY", "")
_cache = {}


def get(path: str, **params: object) -> Any:
    if not KEY:
        raise RuntimeError("TMDB_KEY is not set")
    url = f"https://api.themoviedb.org/3/{path}?" + urllib.parse.urlencode({"api_key": KEY, **params})
    hit = _cache.get(url)
    if hit and hit[0] > time.time():
        return hit[1]
    data = request(url, timeout=15)
    _cache[url] = (time.time() + 3600, data)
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


def seasons(tv_id: int) -> int:
    return get(f"tv/{tv_id}").get("number_of_seasons") or 0
