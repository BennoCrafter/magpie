import json
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

import pytest

from magpie import app
from magpie.api.server import Handler
from magpie.models import Release
from magpie.plugins.indexers.prowlarr import Prowlarr
from magpie.plugins.services.llm import Llm


@pytest.fixture
def base():
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_port}"
    httpd.shutdown()


def call(base, path, body=None, headers=None):
    req = urllib.request.Request(
        base + path, None if body is None else json.dumps(body).encode(), headers or {}
    )
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or "{}")


def test_routes(base):
    jid = app.jobs.add(title="x", status="review", created=0)
    assert call(base, "/api/jobs")[1][0]["id"] == jid
    assert call(base, "/api/search?q=")[0] == 400
    assert call(base, f"/api/jobs/{jid}/remove", {}) == (200, {})
    assert call(base, f"/api/jobs/{jid}/explode", {})[0] == 404
    assert call(base, "/api/settings", {"link_policy": "sometimes"})[0] == 400
    assert call(base, "/api/filters")[1][0]["key"] == "resolution"
    assert {p["name"] for p in call(base, "/api/plugins")[1]} >= {
        "prowlarr",
        "qbittorrent",
        "demo",
        "llm",
        "scope",
        "source",
        "torznab",
    }
    assert call(base, "/api/settings/suggestions", {"plugin": "service.nope", "option": "x"})[0] == 400


def test_test_and_suggestions_use_unsaved_values(base, monkeypatch: pytest.MonkeyPatch):
    seen = []
    monkeypatch.setattr(
        Llm, "models", lambda self: seen.append((self.opt("provider"), self.base())) or ["m1", "m2"]
    )
    body = {"plugin": "service.llm", "option": "model", "values": {"provider": "openai"}}
    assert call(base, "/api/settings/suggestions", body) == (200, ["m1", "m2"])
    assert seen == [("openai", "https://api.openai.com/v1")]  # the draft, not the saved Ollama
    assert "service.llm" not in app.settings.get()["plugins"]  # nothing saved
    assert call(base, "/api/settings/test", body)[1]["text"].startswith("ChatGPT (OpenAI) answered: 2 models")
    monkeypatch.setattr(Prowlarr, "test", lambda self: f"key {self.opt('key')}")
    source = {"id": "prowlarr", "type": "prowlarr", "options": {"key": "draft"}}
    assert call(base, "/api/settings/test", {"source": source}) == (200, {"text": "key draft"})
    monkeypatch.setattr(Prowlarr, "test", lambda self: 1 / 0)
    assert call(base, "/api/settings/test", {"source": source})[0] == 400


def test_indexers_cache(base, monkeypatch: pytest.MonkeyPatch):
    """Kept for the minutes in Settings; ?refresh=1 asks the backend again right away."""
    lists = iter([[{"id": 1, "name": "A"}], [{"id": 1, "name": "A"}, {"id": 2, "name": "B"}]])
    monkeypatch.setattr(Prowlarr, "indexers", lambda self: next(lists))
    assert len(call(base, "/api/indexers")[1]) == 1
    assert len(call(base, "/api/indexers")[1]) == 1  # from the cache
    assert len(call(base, "/api/indexers?refresh=1")[1]) == 2


def test_search_stream(base, monkeypatch: pytest.MonkeyPatch):
    """One event stream; the query goes out padded, results arrive recognized and scored."""
    asked = []

    def search(query, indexer_id):
        asked.append(query)
        if indexer_id == 2:
            raise RuntimeError("down")
        return [
            Release("Rick and Morty S09 1080p", "magnet:?a", seeders=9),
            Release("Rick and Morty S08 1080p", "magnet:?b", seeders=90),
        ]

    monkeypatch.setattr(Prowlarr, "indexers", lambda self: [{"id": 1, "name": "A"}, {"id": 2, "name": "B"}])
    monkeypatch.setattr(Prowlarr, "search", lambda self, query, indexer_id: search(query, indexer_id))
    with urllib.request.urlopen(base + "/api/search?q=rick+and+morty+s9") as r:
        assert r.headers["Content-Type"] == "text/event-stream"
        blocks = r.read().decode().strip().split("\n\n")
    events = [(b.split("\n")[0][7:], json.loads(b.split("\n")[1][6:])) for b in blocks]
    assert events[0] == ("start", {"wanted": "season 9"}) and events[-1][0] == "done"
    assert "rick and morty S09" in asked
    rows = {row["title"]: row for e, d in events if e == "rows" for row in d}
    s9, s8 = rows["Rick and Morty S09 1080p"], rows["Rick and Morty S08 1080p"]
    assert s9["fits"] and not s8["fits"] and s9["meta"]["seasons"] == [9] and s9["meta"]["res"] == "1080p"
    assert any(e == "status" and d["id"] == "prowlarr:2" and d["error"] == "down" for e, d in events)


def test_login_cookie(base):
    """The API wants the session cookie, without a browser prompt; the page itself stays public."""
    app.settings.save({"username": "me", "password": "pw"})
    with pytest.raises(urllib.error.HTTPError) as e:
        urllib.request.urlopen(base + "/api/jobs")
    assert e.value.code == 401 and "WWW-Authenticate" not in e.value.headers
    assert call(base, "/api/login", {"username": "me", "password": "nope"})[0] == 401
    login = urllib.request.Request(
        base + "/api/login", json.dumps({"username": "me", "password": "pw"}).encode()
    )
    with urllib.request.urlopen(login) as r:
        cookie = r.headers["Set-Cookie"]
    assert cookie.startswith("magpie_session=") and "HttpOnly" in cookie
    assert call(base, "/api/jobs", headers={"Cookie": cookie.split(";")[0]})[0] == 200
