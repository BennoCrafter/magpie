"""Plugins that talk to other services, with the network replaced."""

import urllib.error

import pytest

from magpie import plugins
from magpie.models import Query, Release
from magpie.plugins import search
from magpie.plugins.indexers import torznab
from magpie.plugins.mediaservers import jellyfin
from magpie.plugins.services import llm

real_guess = llm.guess  # conftest replaces it in every test
real_updated = jellyfin.Jellyfin.updated  # this too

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


def test_llm_providers(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture):
    sent = []

    def fake(url, data=None, headers=None, timeout=None):
        sent.append((url, data, headers))
        return {"choices": [{"message": {"content": 'Sure! {"title": "Severance"}'}}]}

    monkeypatch.setattr(llm, "request", fake)
    p = llm.Llm({"provider": "ollama"})
    monkeypatch.setattr(plugins, "get", lambda kind, name: p)

    def ollama(url, data, headers=None, timeout=None):
        sent.append(data)
        return {"message": {"content": '{"search": "severence"}'}}

    monkeypatch.setattr(llm, "request", ollama)
    assert (
        real_guess("severence", llm.SPELL) is None and "no title for 'severence'" in capsys.readouterr().out
    )
    assert sent.pop()["format"]["required"] == ["title"]  # Ollama has to answer with a title
    monkeypatch.setattr(llm, "request", fake)
    p = llm.Llm({"provider": "openrouter", "key": "or", "model": "some/model"})
    monkeypatch.setattr(plugins, "get", lambda kind, name: p)
    assert real_guess("severence", llm.SPELL) == {"title": "Severance"}
    url, body, headers = sent[0]
    assert url == "https://openrouter.ai/api/v1/chat/completions" and body["model"] == "some/model"
    assert headers["Authorization"] == "Bearer or"
    assert llm.Llm({"provider": "ollama", "url": "http://box:11434"}).base() == "http://box:11434/v1"
    gemini = "https://generativelanguage.googleapis.com/v1beta/openai"
    assert llm.Llm({"provider": "gemini"}).base() == gemini
    assert llm.Llm({"provider": "custom", "url": f"{gemini}/"}).base() == gemini
    monkeypatch.setattr(llm, "request", lambda *a, **k: {"data": [{"id": "models/gemini-x"}]})
    assert llm.Llm({"provider": "gemini", "key": "g"}).models() == ["gemini-x"]
    monkeypatch.setattr(llm, "request", fake)
    assert llm.Llm({"provider": "anthropic"}).model() == "claude-opus-5-5"
    claude = llm.Llm({"provider": "anthropic", "key": "sk"})
    claude.ask("hi", llm.SCHEMAS[llm.SPELL])
    url, body, headers = sent[-1]
    assert body["response_format"]["type"] == "json_schema"  # the only kind Claude takes
    assert url == "https://api.anthropic.com/v1/chat/completions" and headers["x-api-key"] == "sk"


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


def test_jellyfin_runs_the_chosen_tasks(monkeypatch: pytest.MonkeyPatch):
    sent = []

    def fake(url, data=None, headers=None):
        sent.append((url, data))
        return [
            {"Key": "RefreshLibrary", "Id": "a", "Name": "Scan"},
            {"Key": "TaskExtractMediaSegments", "Id": "b", "Name": "Segments"},
            {"Key": "RefreshTrickplayImages", "Id": "c", "Name": "Trickplay"},
        ]

    monkeypatch.setattr(jellyfin, "request", fake)
    monkeypatch.setattr(jellyfin.Jellyfin, "updated", real_updated)
    j = jellyfin.Jellyfin(
        {
            "url": "http://jf",
            "key": "k",
            "tasks": ["TaskExtractMediaSegments", "Gone", "RefreshTrickplayImages"],
            "tasks_delay": 0.2,
        }
    )
    assert ("TaskExtractMediaSegments", "Segments") in j.suggestions("tasks")
    j.updated(["shows/A/S01E01.mkv"], added=False)  # deleted: nothing to run
    assert j._timer is None
    j.updated(["shows/A/S01E01.mkv"])
    j.updated(["shows/A/S01E02.mkv"])  # replaces the first timer: the tasks run once
    j._timer.join()
    ran = [u for u, d in sent if "/Running/" in u]
    assert ran == ["http://jf/ScheduledTasks/Running/b", "http://jf/ScheduledTasks/Running/c"]
    changes = [d["Updates"][0]["UpdateType"] for u, d in sent if u.endswith("/Library/Media/Updated")]
    assert changes == ["Deleted", "Created", "Created"]


def test_llm_without_schemas_and_what_it_said(monkeypatch: pytest.MonkeyPatch):
    said, p = [], llm.Llm({"provider": "custom", "url": "http://box/v1"})
    monkeypatch.setattr(plugins, "get", lambda kind, name: p)

    def old_server(url, data, headers=None, timeout=None):
        if "response_format" in data:
            raise urllib.error.HTTPError(url, 400, "Bad Request", None, None)
        return {"choices": [{"message": {"content": '{"title": "Severance"}'}}]}

    monkeypatch.setattr(llm, "request", old_server)
    assert real_guess("severence", llm.SPELL, said.append) == {"title": "Severance"}

    def down(url, data, headers=None, timeout=None):
        raise TimeoutError("timed out")

    monkeypatch.setattr(llm, "request", down)
    assert real_guess("severence", llm.SPELL, said.append) is None
    assert said == [{"text": "Severance", "error": False}, {"text": "timed out", "error": True}]


def test_suggest_asks_again(monkeypatch: pytest.MonkeyPatch):
    answers = [
        {"text": "timed out", "error": True},
        {"text": "A", "error": False},
        {"text": "B", "error": False},
    ]
    monkeypatch.setattr(
        search,
        "clean_query",
        lambda text, step: {"query": "", "matches": [], "by": "", "llm": answers.pop(0)},
    )
    asked = [search.suggest("x", fresh=fresh)["llm"]["text"] for fresh in (False, False, False, True)]
    assert asked == ["timed out", "A", "A", "B"]  # a failure isn't kept, "Try again" asks anew
