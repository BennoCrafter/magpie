"""Prowlarr: the indexer search backend."""

import json
import os
import time
import urllib.error
import urllib.parse
from typing import Any

from services.http import request

URL, KEY = os.environ.get("PROWLARR_URL", "http://localhost:9696"), os.environ.get("PROWLARR_KEY", "")
# qBittorrent fetches .torrent links itself, from inside the VPN network, where Prowlarr is on localhost
URL_FOR_QBIT = os.environ.get("PROWLARR_FOR_QBIT", "http://localhost:9696")
_unpaused = {}


def _get(path: str, data: object = None, timeout: int = 30) -> Any:
    headers = {"X-Api-Key": KEY, **({"Content-Type": "application/json"} if data is not None else {})}
    return request(f"{URL}/api/v1/{path}", data, headers=headers, timeout=timeout)


def indexers() -> list[dict]:
    return [{"id": i["id"], "name": i["name"]} for i in _get("indexer") if i.get("enable")]


def search(query: str, indexer_id: int, retry: bool = True) -> list[dict]:
    params = urllib.parse.urlencode(
        {"query": query, "indexerIds": indexer_id, "type": "search", "limit": 100}
    )
    try:
        rows = _get(f"search?{params}", timeout=90)
    except urllib.error.HTTPError as e:
        try:
            message = json.loads(e.read()).get("message", "")
        except ValueError:
            message = ""
        if "unavailable" not in message:
            raise RuntimeError(message or str(e)) from e
        # Prowlarr pauses an indexer for minutes after one failed request (e.g. a VPN DNS hiccup);
        # its "test" lifts the pause when the site answers again. At most once a minute per indexer.
        if retry and time.time() - _unpaused.get(indexer_id, 0) > 60:
            _unpaused[indexer_id] = time.time()
            try:
                _get("indexer/test", _get(f"indexer/{indexer_id}"), timeout=90)
                return search(query, indexer_id, retry=False)
            except (urllib.error.URLError, RuntimeError):
                pass
        raise RuntimeError("unreachable right now (Prowlarr paused it after connection errors)") from e
    return [
        {
            "title": r["title"],
            "size": r.get("size") or 0,
            "seeders": r.get("seeders") or 0,
            "leechers": r.get("leechers") or 0,
            "indexer": r.get("indexer"),
            "date": r.get("publishDate"),
            "info": r.get("infoUrl"),
            "hash": (r.get("infoHash") or "").lower(),
            "url": r.get("magnetUrl") or r.get("downloadUrl"),
        }
        for r in rows
        if r.get("magnetUrl") or r.get("downloadUrl")
    ]


def url_for_qbit(url: str) -> str:
    return URL_FOR_QBIT + url[len(URL) :] if url.startswith(URL) else url
