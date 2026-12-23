"""Prowlarr: the indexer search backend."""

import json
import time
import urllib.error
import urllib.parse
from typing import Any

from magpie.models import Release
from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.indexers.base import IndexerBackend

_unpaused: dict[
    tuple[str, int], float
] = {}  # (Prowlarr url, indexer id) -> when magpie last lifted its pause


@register
class Prowlarr(IndexerBackend):
    name = "prowlarr"
    label = "Prowlarr"
    description = "Searches every indexer you set up in Prowlarr. Each one is asked on its own, so fast ones show results first."
    options = (
        Option(
            "url",
            "URL",
            "http://localhost:9696",
            "Where magpie reaches Prowlarr, for example http://myserver:9696.",
            env="PROWLARR_URL",
        ),
        Option(
            "key",
            "API key",
            "",
            "Found in Prowlarr → Settings → General → Security.",
            env="PROWLARR_KEY",
            secret=True,
        ),
        Option(
            "url_for_client",
            "Prowlarr as the download client sees it",
            "http://localhost:9696",
            "How the download client reaches Prowlarr. Some results are .torrent links to Prowlarr itself, which it fetches on its own. "
            "qBittorrent behind a VPN container usually reaches Prowlarr at http://localhost:9696, the default. Leave "
            "empty if the client uses the same URL as magpie.",
            env="PROWLARR_FOR_QBIT",
            more=True,
        ),
        Option(
            "limit",
            "Results per indexer",
            100,
            "More results find rarer releases but make each search slower.",
            min=10,
            max=1000,
            more=True,
        ),
        Option(
            "timeout",
            "Search timeout (s)",
            90,
            "How long to wait for an indexer before marking it as failed.",
            min=5,
            max=600,
            more=True,
        ),
        Option(
            "unpause_seconds",
            "Unpause retry (s)",
            60,
            "How often magpie may end an indexer's pause. Prowlarr pauses one for several minutes after a failed "
            "request; magpie then asks it to test the indexer again, which ends the pause once the site answers.",
            min=0,
            more=True,
        ),
    )

    def _get(self, path: str, data: object = None, timeout: float = 30) -> Any:
        headers = {
            "X-Api-Key": self.opt("key"),
            **({"Content-Type": "application/json"} if data is not None else {}),
        }
        return request(f"{self.opt('url')}/api/v1/{path}", data, headers=headers, timeout=timeout)

    def indexers(self) -> list[dict]:
        return [
            {"id": i["id"], "name": i["name"], "language": i.get("language")}
            for i in self._get("indexer")
            if i.get("enable")
        ]

    def search(self, query: str, indexer_id: int, retry: bool = True) -> list[Release]:
        params = urllib.parse.urlencode(
            {"query": query, "indexerIds": indexer_id, "type": "search", "limit": self.opt("limit")}
        )
        try:
            rows = self._get(f"search?{params}", timeout=self.opt("timeout"))
        except urllib.error.HTTPError as e:
            try:
                message = json.loads(e.read()).get("message", "")
            except ValueError:
                message = ""
            if "unavailable" not in message:
                raise RuntimeError(message or str(e)) from e
            # Prowlarr pauses an indexer for minutes after one failed request (e.g. a VPN DNS hiccup);
            # its "test" lifts the pause when the site answers again
            pause_key = (self.opt("url"), indexer_id)
            if retry and time.time() - _unpaused.get(pause_key, 0) > self.opt("unpause_seconds"):
                _unpaused[pause_key] = time.time()
                try:
                    self._get("indexer/test", self._get(f"indexer/{indexer_id}"), timeout=self.opt("timeout"))
                    return self.search(query, indexer_id, retry=False)
                except (urllib.error.URLError, RuntimeError):
                    pass
            raise RuntimeError("unreachable right now (Prowlarr paused it after connection errors)") from e
        return [
            Release(
                title=r["title"],
                url=r.get("magnetUrl") or r.get("downloadUrl"),
                size=r.get("size") or 0,
                seeders=r.get("seeders") or 0,
                leechers=r.get("leechers") or 0,
                indexer=r.get("indexer"),
                date=r.get("publishDate"),
                info=r.get("infoUrl"),
                hash=(r.get("infoHash") or "").lower(),
                categories=[c["name"] for c in r.get("categories") or [] if c.get("name")],
            )
            for r in rows
            if r.get("magnetUrl") or r.get("downloadUrl")
        ]

    def url_for_client(self, url: str) -> str:
        own, theirs = self.opt("url"), self.opt("url_for_client")
        return theirs + url[len(own) :] if theirs and url.startswith(own) else url

    def test(self) -> str:
        version = self._get("system/status").get("version", "?")
        found = self.indexers()
        return f"Prowlarr {version}: {len(found)} indexers ({', '.join(i['name'] for i in found[:5])}{'…' if len(found) > 5 else ''})"
