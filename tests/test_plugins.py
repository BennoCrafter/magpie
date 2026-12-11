"""Plugins that talk to other services, with the network replaced."""

import pytest

from magpie import plugins
from magpie.models import Query, Release
from magpie.plugins.indexers import torznab
from magpie.plugins.services import llm

real_guess = llm.guess  # conftest replaces it in every test

FEED = """<?xml version="1.0"?>
<rss xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>
<item><title>Rick and Morty S09 1080p WEB-DL</title><size>8000</size><link>http://j/dl/1</link>
  <torznab:attr name="seeders" value="12"/><torznab:attr name="peers" value="15"/>
  <torznab:attr name="infohash" value="ABC"/></item>
<item><title>No link at all</title></item>
</channel></rss>"""


def test_torznab(monkeypatch: pytest.MonkeyPatch):
    asked = []
    monkeypatch.setattr(torznab, "request", lambda url, **kw: asked.append(url) or FEED)
    src = torznab.Torznab({"id": "j", "name": "Jackett", "options": {"url": "http://j/api", "key": "k"}})
    [r] = src.search("rick and morty S09", 0)
    assert (r.title, r.url, r.size, r.seeders, r.leechers, r.hash, r.indexer) == (
        "Rick and Morty S09 1080p WEB-DL", "http://j/dl/1", 8000, 12, 3, "abc", "Jackett"
    )  # fmt: skip
    assert asked[0].startswith("http://j/api?t=search&q=rick+and+morty+S09") and "apikey=k" in asked[0]
    monkeypatch.setattr(
        torznab, "request", lambda url, **kw: '<error code="100" description="Invalid API Key"/>'
    )
    with pytest.raises(RuntimeError, match="Invalid API Key"):
        src.search("x", 0)


def test_source_quality():
    source = plugins.get("scorer", "source")
    points = {
        s: source.score(Release("x", "m", meta={"source": s}), Query.parse("x"))
        for s in ("BluRay", "WEBRip", "CAM")
    }
    assert points["BluRay"] > points["WEBRip"] > 0 > points["CAM"]


def test_llm_providers(monkeypatch: pytest.MonkeyPatch):
    sent = []

    def fake(url, data=None, headers=None, timeout=None):
        sent.append((url, data, headers))
        return {"choices": [{"message": {"content": 'Sure! {"title": "Severance"}'}}]}

    monkeypatch.setattr(llm, "request", fake)
    p = llm.Llm({"provider": "openrouter", "key": "or", "model": "some/model"})
    monkeypatch.setattr(plugins, "get", lambda kind, name: p)
    assert real_guess("severence", llm.SPELL) == {"title": "Severance"}
    url, body, headers = sent[0]
    assert url == "https://openrouter.ai/api/v1/chat/completions" and body["model"] == "some/model"
    assert headers["Authorization"] == "Bearer or"
    assert llm.Llm({"provider": "ollama", "url": "http://box:11434"}).base() == "http://box:11434/v1"
    assert llm.Llm({"provider": "anthropic"}).model() == "claude-opus-5-5"


def test_prowlarr_links_for_the_client():
    """By default the client fetches Prowlarr's .torrent links at localhost (it sits in the VPN network), as before 1.3."""
    from magpie.plugins.indexers.prowlarr import Prowlarr

    p = Prowlarr({"id": "p", "name": "P", "options": {"url": "http://host.docker.internal:9696"}})
    assert (
        p.url_for_client("http://host.docker.internal:9696/1/download?x")
        == "http://localhost:9696/1/download?x"
    )
    assert p.url_for_client("magnet:?xt=abc") == "magnet:?xt=abc"
    p = Prowlarr({"id": "p", "name": "P", "options": {"url": "http://pr:9696", "url_for_client": ""}})
    assert p.url_for_client("http://pr:9696/1/download") == "http://pr:9696/1/download"
