import pytest

from magpie import app, plugins
from magpie.plugins.services import tmdb


@pytest.mark.parametrize(
    "bad",
    [
        {"link_policy": "sometimes"},
        {"discord_webhook": "ftp://evil"},
        {"username": "ben"},
        {"stalled_hours": "x"},
        {"indexer_minutes": "soon"},
        {"use": {"client": "transmission"}},
        {"plugins": {"service.library": {"library": "/nope"}}},
        {"plugins": {"indexer.nope": {}}},
    ],
)
def test_rejects(bad):
    with pytest.raises(ValueError):
        app.settings.save(bad)


def test_login():
    assert app.settings.check_login("", "")  # no login configured
    s = app.settings.save({"username": "ben", "password": "pw"})
    assert s["auth"] and s["password"] == ""
    assert app.settings.check_login("ben", "pw")
    assert not app.settings.check_login("ben", "nope") and not app.settings.check_login("", "")
    token = app.sessions.token()
    assert app.sessions.check(token)
    app.settings.save({"username": "ben", "password": "new"})  # a new password signs everyone out
    assert not app.sessions.check(token)
    app.settings.save({"username": ""})
    assert app.settings.check_login("", "")


def test_plugin_options(monkeypatch: pytest.MonkeyPatch):
    """Env defaults, validated values, secrets never leave the server, reset goes back to the defaults."""
    monkeypatch.setenv("QBIT_DOWNLOADS", "/data/torrents")
    qbit = plugins.get("client", "qbittorrent")
    s = app.settings.public()["plugins"]
    assert (
        s["client.qbittorrent"]["downloads"] == "/data/torrents" and s["client.qbittorrent"]["password"] == ""
    )
    s = app.settings.save(
        {"plugins": {"client.qbittorrent": {"password": "sekrit", "url": "http://qb:8090"}}}
    )
    assert s["plugins"]["client.qbittorrent"]["password"] == ""
    assert s["plugins"]["client.qbittorrent"]["secrets_set"] == ["password"]
    assert qbit.opt("password") == "sekrit" and qbit.opt("url") == "http://qb:8090"
    app.settings.save({"plugins": {"client.qbittorrent": {"password": ""}}})
    assert qbit.opt("password") == "sekrit"  # an empty secret field keeps the stored one
    app.settings.save({"plugins": {"client.qbittorrent": {"reset": True}}})
    assert qbit.opt("password") == "" and qbit.opt("url") == "http://localhost:8090"
    app.settings.save({"plugins": {"scorer.health": {"enabled": False}}})
    assert "health" not in [p.name for p in plugins.active("scorer")]
    with pytest.raises(ValueError):
        app.settings.save({"plugins": {"service.llm": {"provider": "skynet"}}})  # not one of the choices


def test_sources():
    """Indexer sources: a list of instances, each with its own options; secrets stay on the server."""
    assert [s.id for s in plugins.sources()] == ["prowlarr"]  # the default
    saved = app.settings.save(
        {
            "sources": [
                {
                    "id": "prowlarr",
                    "type": "prowlarr",
                    "name": "Prowlarr",
                    "options": {"key": "pk", "limit": 5},
                    "disabled": [3],
                },
                {
                    "type": "torznab",
                    "name": "My Jackett",
                    "options": {"url": "http://j:9117/api", "key": "jk"},
                },
                {"type": "torznab", "name": "My Jackett", "enabled": False, "options": {}},
            ]
        }
    )["sources"]
    assert [s["id"] for s in saved] == ["prowlarr", "my-jackett", "my-jackett-2"]
    assert saved[0]["options"]["key"] == "" and saved[0]["secrets_set"] == ["key"]
    prowlarr, jackett = plugins.sources()  # the third is off
    assert prowlarr.opt("key") == "pk" and prowlarr.opt("limit") == 10 and prowlarr.disabled == {3}
    assert jackett.opt("url") == "http://j:9117/api" and jackett.title == "My Jackett"
    app.settings.save({"sources": [{**saved[0], "options": {"key": ""}}]})
    assert plugins.sources()[0].opt("key") == "pk"  # kept
    with pytest.raises(ValueError):
        app.settings.save({"sources": [{"type": "nope"}]})


def test_llm_url_from_ollama_env(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("OLLAMA_URL", "http://box:11434")
    assert plugins.get("service", "llm").base() == "http://box:11434/v1"


def test_tmdb_details(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(
        tmdb, "get", lambda path, **params: {"id": 7, "name": "Severance", "first_air_date": "2022-02-18"}
    )
    assert tmdb.details("tv", 7) == {
        "kind": "tv", "id": 7, "title": "Severance", "original": "", "year": 2022, "popularity": 0, "poster": None
    }  # fmt: skip


def test_custom_filters():
    s = app.settings.save(
        {"custom_filters": [{"name": "No WEBRip", "words": ["webrip", " web rip ", ""]}, {"words": []}]}
    )
    assert s["custom_filters"] == [
        {"name": "No WEBRip", "words": ["webrip", "web rip"], "hide": True}
    ]  # empty ones go
    from magpie.plugins.filters.builtin import custom

    assert custom()[0]["key"] == "custom-0" and custom()[0]["words"] == ["webrip", "web rip"]
    with pytest.raises(ValueError):
        app.settings.save({"custom_filters": "webrip"})


def test_jellyfin_link(monkeypatch: pytest.MonkeyPatch):
    from magpie.plugins.mediaservers.jellyfin import Jellyfin

    asked = []
    monkeypatch.setattr(Jellyfin, "_get", lambda self, path: asked.append(path) or {"Items": [{"Id": "abc"}]})
    jf = Jellyfin({"url": "http://jf:8096", "web_url": "https://tv.example"})
    assert jf.link("tv", 60625) == "https://tv.example/web/#/details?id=abc"
    assert "IncludeItemTypes=Series" in asked[0] and "AnyProviderIdEquals=Tmdb.60625" in asked[0]
    monkeypatch.setattr(Jellyfin, "_get", lambda self, path: {"Items": []})
    assert jf.link("movie", 1) is None


def test_folder_status(tmp_path):
    from magpie.plugins.services.library import folders

    (tmp_path / "downloads").mkdir()
    (tmp_path / "library").mkdir()
    s = folders(str(tmp_path / "downloads"), str(tmp_path / "library"))
    assert s["downloads"]["found"] and s["library"]["writable"] and s["library"]["free"] > 0
    assert s["same_disk"] is True
    s = folders(str(tmp_path / "downloads"), str(tmp_path / "nope"))
    assert s["library"] == {"found": False, "writable": False, "free": None} and s["same_disk"] is None
    assert folders("", "")["downloads"]["found"] is False  # an empty path isn't the current folder


def test_default_filters_hold_several():
    assert app.settings.get()["filters"]["resolution"] == []
    s = app.settings.save({"filters": {"resolution": ["2160p", "1080p"], "codec": "x265", "language": ""}})
    assert s["filters"]["resolution"] == ["2160p", "1080p"]
    assert (
        s["filters"]["codec"] == ["x265"] and s["filters"]["language"] == []
    )  # an old backup's single values
    app.settings.file.write_text('{"filters": {"codec": "x264"}}')  # saved before several could be picked
    assert app.settings.get()["filters"]["codec"] == ["x264"]


def test_setup_wizard_only_on_new_installs(tmp_path):
    assert app.settings.get()["setup_done"] is False  # and saving a step doesn't end it
    assert app.settings.save({"setup_done": True})["setup_done"] is True
    old = tmp_path / "old"  # set up through the environment: jobs, but never saved settings
    old.mkdir()
    (old / "jobs.db").touch()
    app.init(old)
    assert app.settings.get()["setup_done"] is True
