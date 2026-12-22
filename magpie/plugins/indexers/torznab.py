"""Torznab: the search API that Jackett, Prowlarr (per indexer), NZBHydra and many trackers offer. One source is one
feed; Jackett's "all" feed searches all of Jackett's indexers at once."""

import urllib.parse
import xml.etree.ElementTree as ET

from magpie.models import Release
from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.indexers.base import CATEGORIES, IndexerBackend

ATTR = "{http://torznab.com/schemas/2015/feed}attr"


@register
class Torznab(IndexerBackend):
    name = "torznab"
    label = "Torznab"
    description = (
        "Any Torznab feed: Jackett, a single Prowlarr indexer, NZBHydra, or a tracker that offers one."
    )
    options = (
        Option(
            "url",
            "Torznab URL",
            "",
            "The feed's API address, for example http://host:9117/api/v2.0/indexers/all/results/torznab/api for all "
            "of Jackett, or http://host:9696/5/api for Prowlarr's indexer 5.",
        ),
        Option(
            "key",
            "API key",
            "",
            "The feed's key. Jackett shows it at the top right of its page.",
            secret=True,
        ),
        Option("limit", "Results", 100, "At most this many results per search.", min=10, max=1000, more=True),
        Option("timeout", "Search timeout (s)", 60, min=5, max=600, more=True),
    )

    def _get(self, **params: object) -> ET.Element:
        query = urllib.parse.urlencode({**params, "apikey": self.opt("key")})
        url = self.opt("url")
        if not url:
            raise ValueError("no Torznab URL")
        text = request(f"{url}{'&' if '?' in url else '?'}{query}", timeout=self.opt("timeout"), raw=True)
        root = ET.fromstring(text)
        if root.tag == "error":
            raise RuntimeError(root.get("description") or f"error {root.get('code')}")
        return root

    def indexers(self) -> list[dict]:
        return [{"id": 0, "name": self.title}]

    def search(self, query: str, indexer_id: int) -> list[Release]:
        out = []
        for item in self._get(t="search", q=query, limit=self.opt("limit")).iter("item"):
            attrs = {a.get("name"): a.get("value") for a in item.iter(ATTR)}
            enclosure = item.find("enclosure")
            url = (
                attrs.get("magneturl")
                or (enclosure.get("url") if enclosure is not None else None)
                or item.findtext("link")
            )
            if not url:
                continue
            out.append(
                Release(
                    title=item.findtext("title") or "",
                    url=url,
                    size=int(
                        item.findtext("size")
                        or attrs.get("size")
                        or (enclosure.get("length") if enclosure is not None else 0)
                        or 0
                    ),
                    seeders=int(attrs.get("seeders") or 0),
                    leechers=max(int(attrs.get("peers") or 0) - int(attrs.get("seeders") or 0), 0),
                    indexer=item.findtext("jackettindexer") or self.title,
                    date=item.findtext("pubDate"),
                    info=item.findtext("comments"),
                    hash=(attrs.get("infohash") or "").lower(),
                    categories=[
                        CATEGORIES.get(v, v)
                        for a in item.iter(ATTR)
                        if a.get("name") == "category" and (v := a.get("value"))
                    ],
                )
            )
        return out

    def test(self) -> str:
        server = self._get(t="caps").find("server")
        name = server.get("title") if server is not None else None
        return f"{name or 'The feed'} answered"
