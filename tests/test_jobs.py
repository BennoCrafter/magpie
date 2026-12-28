"""The job flow: the real QBittorrent class over a fake Web API, so its state mapping is tested too."""

import time
import urllib.error
from pathlib import Path

import pytest
from conftest import GB

from magpie import app, plugins
from magpie.api import routes
from magpie.plugins.clients import qbittorrent

SHOW = "shows/Dexter - Resurrection (2025)/Season 02/Dexter - Resurrection (2025)"


class FakeQbit:
    def __init__(self, torrent: dict, files: list[dict]) -> None:
        self.torrent, self.files, self.deleted = torrent, files, []

    def __call__(self, path: str, data: dict | None = None):
        if path.startswith("torrents/delete"):
            self.deleted.append(data["hashes"])
        elif path.startswith("torrents/info"):
            tag = path.partition("?tag=")[2]
            return [self.torrent] if not tag or tag in self.torrent["tags"].split(", ") else []
        elif path.startswith("torrents/addTags"):
            if self.torrent.get("fail"):
                raise RuntimeError("nope")
            self.torrent["tags"] = data["tags"].replace(",", ", ")
        elif path.startswith("torrents/files"):
            return self.files


def torrent(hash_: str, job: int) -> dict:
    return {
        "hash": hash_,
        "tags": f"magpie, g{job}",
        "state": "downloading",
        "progress": 0.5,
        "dlspeed": 1000,
        "eta": 60,
        "save_path": "/downloads/",
        "name": "some release",
        "size": GB,
    }


def downloaded(root: Path, files: list[dict]) -> None:
    for f in files:
        (root / "media/downloads" / f["name"]).parent.mkdir(parents=True, exist_ok=True)
        (root / "media/downloads" / f["name"]).write_text(f["name"])


def test_review_fix_link_cleanup_unlink(root: Path, sent: dict, monkeypatch: pytest.MonkeyPatch):
    lib = root / "media/library"
    (lib / "shows/Dexter - Resurrection (2025)/Season 02").mkdir(
        parents=True
    )  # an old-style folder gets reused
    pack = "Dexter Resurrection S02 1080p"
    files = [
        {"name": f"{pack}/Dexter.Resurrection.S02E01.1080p.mkv", "size": GB},
        {"name": f"{pack}/Dexter.Resurrection.S02E02.1080p.mkv", "size": GB},
        {"name": f"{pack}/Dexter.Resurrection.S02E02.1080p.deu.forced.srt", "size": 50_000},
        {"name": f"{pack}/Sample/sample.mkv", "size": 30 << 20},
        {"name": f"{pack}/Bonus.mkv", "size": GB},
        {"name": f"{pack}/info.nfo", "size": 1000},
    ]
    downloaded(root, files)
    qbit = FakeQbit(torrent("abc", 1), files)
    monkeypatch.setattr(plugins.client(), "_api", qbit)
    worker = app.worker

    jid = app.actions.add("Dexter.Resurrection.S02.1080p", "magnet:?xt=urn:btih:abc")
    worker.sync()
    j = app.jobs.get(jid)
    assert (j["status"], j["hash"], j["match"]["id"], len(j["files"])) == ("downloading", "abc", 259909, 6)
    files[0]["progress"] = 0.4
    worker.sync()
    assert {r["name"]: r["progress"] for r in app.jobs.get(jid)["files"]}[files[0]["name"]] == 0.4  # per file

    qbit.torrent.update(state="uploading", progress=1)
    worker.sync()
    assert (
        app.jobs.get(jid)["status"] == "review"
    )  # Bonus.mkv has no episode number -> low -> wait for the user
    assert any("Needs review" in n for n in sent["discord"])

    app.actions.rematch(jid, {"files": [{"name": f"{pack}/Bonus.mkv", "season": 2, "episodes": [3]}]})
    j = app.jobs.get(jid)
    assert j["status"] == "linked" and len(j["linked"]) == 4
    ep1 = lib / f"{SHOW} S02E01.mkv"
    src = root / "media/downloads" / pack / "Dexter.Resurrection.S02E01.1080p.mkv"
    assert ep1.stat().st_ino == src.stat().st_ino  # a hardlink, not a copy
    assert (lib / f"{SHOW} S02E03.mkv").exists()
    assert sent["mediaserver"][0].startswith("shows/")

    qbit.torrent.update(state="stoppedUP")  # share limit reached
    app.settings.save({"cleanup": False})
    worker.sync()
    assert qbit.deleted == [] and app.jobs.get(jid)["cleaned"] == 0  # the download stays when cleanup is off
    app.settings.save({"cleanup": True})
    worker.sync()
    assert qbit.deleted == ["abc"] and app.jobs.get(jid)["cleaned"] == 1

    app.actions.unlink(jid)
    assert not ep1.exists() and app.jobs.get(jid)["linked"] == []
    assert (lib / "shows").is_dir()  # empty show folders go, the library root stays


def test_finished_episodes_link_early(root: Path, sent: dict, monkeypatch: pytest.MonkeyPatch):
    lib = root / "media/library"
    pack = "Dexter Resurrection S02 720p"
    files = [
        {"name": f"{pack}/Dexter.Resurrection.S02E0{n}.720p.mkv", "size": GB, "progress": 0} for n in (4, 5)
    ]
    downloaded(root, files)
    qbit = FakeQbit(torrent("def", 1), files)
    monkeypatch.setattr(plugins.client(), "_api", qbit)
    app.settings.save({"notify": {"review": True, "stalled": True, "failed": True, "added": True}})

    jid = app.actions.add("Dexter.Resurrection.S02.720p", "magnet:?xt=urn:btih:def")
    app.worker.sync()
    assert app.jobs.get(jid)["linked"] in (None, [])  # nothing finished yet
    files[0]["progress"] = 1
    app.worker.sync()
    j = app.jobs.get(jid)
    card = next(n for n in sent["discord"] if "## Dexter: Resurrection (2025) S02" in n and "S02E04" in n)
    assert "1.1 GB" in card and "2.1 GB" not in card  # the episode's size, not the pack's
    assert j["status"] == "downloading" and j["linked"] == [
        "shows/Dexter - Resurrection (2025) [tmdbid-259909]/Season 02/Dexter - Resurrection (2025) S02E04.mkv"
    ]
    files[1]["progress"] = 1
    qbit.torrent.update(state="uploading", progress=1)
    app.worker.sync()
    j = app.jobs.get(jid)
    assert j["status"] == "linked" and len(j["linked"]) == 2
    assert not list(lib.rglob("*.magpie-tmp"))  # re-linking an early episode leaves no temp link behind


def test_demo_client(root: Path):
    """Downloads nothing, but writes stand-in files, so the whole flow runs; then stops seeding."""
    app.settings.save(
        {"use": {"client": "demo"}, "plugins": {"client.demo": {"find_peers": 0, "download": 0, "seed": 0}}}
    )
    jid = app.actions.add("Dune.2021.1080p", "magnet:?xt=urn:btih:d00d&dn=Dune.2021.1080p&xl=4000000000")
    app.worker.sync()  # plans the files
    time.sleep(0.01)
    app.worker.sync()  # done -> linked
    j = app.jobs.get(jid)
    assert j["status"] == "linked", j
    assert (root / "media/library" / j["linked"][0]).read_text().startswith("demo download of")
    app.worker.sync()  # stopped seeding -> the download goes
    assert app.jobs.get(jid)["cleaned"] == 1 and not list((root / "media/downloads").iterdir())


def test_rejects_non_torrent_links():
    with pytest.raises(ValueError):
        app.actions.add("x", "file:///etc/passwd")


def test_old_jobs_get_posters(monkeypatch: pytest.MonkeyPatch):
    from magpie.plugins.services import tmdb

    monkeypatch.setattr(tmdb, "details", lambda kind, id_: {"poster": f"/{kind}{id_}.jpg"})
    jid = app.jobs.add(title="x", status="linked", created=0)
    app.jobs.update(jid, match={"kind": "tv", "id": 7, "title": "Severance"})
    app.worker.add_posters()
    assert app.jobs.get(jid)["match"]["poster"] == "/tv7.jpg"


def test_import_tagged_by_hand(root: Path, sent: dict, monkeypatch: pytest.MonkeyPatch):
    """A torrent tagged "magpie" in qBittorrent becomes a job; it links like any other but is never cleaned up."""
    files = [{"name": "Dexter.Resurrection.S02E01.1080p.mkv", "size": GB, "progress": 1}]
    downloaded(root, files)
    qbit = FakeQbit(
        {
            **torrent("abc", 0),
            "tags": "magpie",
            "name": "Dexter.Resurrection.S02E01.1080p",
            "state": "pausedUP",
        },
        files,
    )
    monkeypatch.setattr(plugins.client(), "_api", qbit)
    app.worker.sync()
    (j,) = app.jobs.all()
    assert (j["title"], j["hash"], j["imported"], qbit.torrent["tags"]) == (
        "Dexter.Resurrection.S02E01.1080p",
        "abc",
        1,
        f"magpie, g{j['id']}",
    )
    app.worker.sync()
    app.worker.sync()
    assert app.jobs.get(j["id"])["status"] == "linked" and qbit.deleted == []  # stopped seeding, still kept


def test_import_picked_from_client(root: Path, monkeypatch: pytest.MonkeyPatch):
    qbit = FakeQbit({**torrent("abc", 0), "tags": "", "name": "Dexter.Resurrection.S02E01.1080p"}, [])
    monkeypatch.setattr(plugins.client(), "_api", qbit)
    app.worker.sync()
    assert app.jobs.all() == []  # untagged torrents are left alone
    assert [t.hash for t in plugins.client().untracked()] == ["abc"]
    jid = app.actions.import_torrent("abc")
    assert app.jobs.get(jid)["imported"] == 1 and plugins.client().untracked() == []
    with pytest.raises(ValueError):
        app.actions.import_torrent("abc")


def test_failed_import_is_not_retried(root: Path, monkeypatch: pytest.MonkeyPatch):
    qbit = FakeQbit({**torrent("abc", 0), "tags": "magpie", "fail": True}, [])
    monkeypatch.setattr(plugins.client(), "_api", qbit)
    app.worker.sync()
    app.worker.sync()
    assert [j["status"] for j in app.jobs.all()] == ["error"]


@pytest.fixture
def refusing(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """qBittorrent over HTTP that only takes the password "right"; the list holds every login tried."""
    logins, inside = [], []

    def request(url: str, data: dict | None = None, **_):
        if url.endswith("auth/login"):
            logins.append(data["password"])
            inside[:] = [1] if data["password"] == "right" else []
            return "Ok." if inside else "Fails."
        if not inside:
            raise urllib.error.HTTPError(url, 403, "Forbidden", None, None)
        return "v5.0" if url.endswith("version") else []

    monkeypatch.setattr(qbittorrent, "request", request)
    monkeypatch.setattr(qbittorrent.QBittorrent, "_refused", {})
    return logins


def test_refused_login_is_not_retried(refusing: list[str]):
    qbit = plugins.client()
    app.settings.save({"plugins": {"client.qbittorrent": {"password": "wrong"}}})
    for _ in range(3):
        with pytest.raises(RuntimeError, match="refused the login"):
            app.worker.sync()
    assert refusing == ["wrong"] and "refused" in qbit.problem()
    with pytest.raises(ValueError, match="refused"):  # the badges don't try again, the Test button does
        routes.test({"plugin": "client.qbittorrent", "auto": True})
    assert refusing == ["wrong"]
    with pytest.raises(ValueError, match="refused"):
        routes.test({"plugin": "client.qbittorrent"})
    assert refusing == ["wrong", "wrong"]
    app.settings.save({"plugins": {"client.qbittorrent": {"password": "right"}}})
    app.worker.sync()  # another password: goes on by itself
    assert refusing[-1] == "right" and qbit.problem() == ""


def test_cancel_works_without_the_client(refusing: list[str]):
    job = app.jobs.add(title="x", status="downloading", hash="abc", created=time.time())
    assert "may still be in qBittorrent" in app.actions.cancel(job)["warning"]
    assert app.jobs.get(job)["status"] == "cancelled"
    app.settings.save({"plugins": {"client.qbittorrent": {"password": "right"}}})
    job = app.jobs.add(title="y", status="downloading", hash="def", created=time.time())
    assert app.actions.cancel(job) == {"warning": None}
    job = app.jobs.add(title="z", status="downloading", created=time.time())  # not listed by the client yet
    assert "doesn't list" in app.actions.cancel(job)["warning"]


def test_seed_rules(monkeypatch: pytest.MonkeyPatch):
    added = []
    monkeypatch.setattr(plugins.client(), "_api", lambda path, data=None: added.append(data))

    def limits(indexer: str | None) -> list:
        app.actions.add("x", "magnet:?xt=urn:btih:abc", indexer=indexer)
        keys = ("ratioLimit", "seedingTimeLimit", "inactiveSeedingTimeLimit", "shareLimitsMode")
        return [added[-1].get(k) for k in keys]

    assert limits("1337x") == [None] * 4  # no rule: qBittorrent's own limits
    rules = [
        {"indexer": "RocketHD (API)", "until": "forever", "ratio": 1, "days": 7},
        {"indexer": "HD-Space", "until": "both", "ratio": 1.5, "days": 0.5},
    ]
    app.settings.save({"seed_rules": rules, "seed_default": {"until": "either", "ratio": None, "days": 7}})
    assert limits("rockethd (api)") == [-1, -1, -1, "MatchAny"]
    assert limits("HD-Space") == [1.5, 720, -1, "MatchAll"]
    assert limits("1337x") == limits(None) == [-1, 10080, -1, "MatchAny"]
    for bad in (
        [{"indexer": "", "until": "forever"}],
        [rules[0], rules[0]],
        [{"indexer": "x", "until": "either", "ratio": None, "days": ""}],
        [{"indexer": "x", "until": "both", "ratio": "nan"}],
        [{"indexer": "x", "until": "either", "days": -1}],
    ):
        with pytest.raises(ValueError):
            app.settings.save({"seed_rules": bad})


def test_client_seed_limits(monkeypatch: pytest.MonkeyPatch):
    prefs = {
        "max_ratio_enabled": True,
        "max_ratio": 2,
        "max_seeding_time_enabled": True,
        "max_seeding_time": 10080,
        "max_inactive_seeding_time_enabled": False,
        "max_inactive_seeding_time": -1,
        "max_ratio_act": 3,
    }
    monkeypatch.setattr(plugins.client(), "_api", lambda path, data=None: prefs)
    want = {"until": "either", "ratio": 2, "days": 7, "idle_days": None, "removes": True, "both": False}
    assert routes.GET["/api/client/seeding"]({}) == want
    prefs |= {"share_limits_mode": "MatchAll", "max_ratio_enabled": False, "max_ratio_act": 0}
    assert plugins.client().seed_limits() == {
        **want,
        "until": "both",
        "ratio": None,
        "removes": False,
        "both": True,
    }
