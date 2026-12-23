"""Library layout: folders and name templates, folder rules by category or indexer, and search languages per
indexer."""

import urllib.error
from pathlib import Path

import pytest
from conftest import GB
from test_jobs import FakeQbit, downloaded, torrent

from magpie import app, plugins
from magpie.models import Release
from magpie.naming.plan import examples, pick_root, plan
from magpie.plugins import search
from magpie.plugins.indexers.prowlarr import Prowlarr
from magpie.plugins.services import tmdb

DUNE = {"kind": "movie", "id": 438631, "title": "Dune", "year": 2021, "confidence": "high"}


def test_templates(root: Path):
    app.settings.save(
        {
            "plugins": {
                "service.layout": {
                    "movies": "Filme/",
                    "movie_template": "{title} [{year}]/{title}",
                    "episode_template": "{title}/S{season}/{title} {season}x{episode:02}",
                }
            }
        }
    )
    rows = plan(DUNE, [{"name": "Dune.2021.mkv", "size": GB}], app.library.root)
    assert rows[0]["dest"] == "Filme/Dune [2021]/Dune.mkv"
    show = {"kind": "tv", "id": 1, "title": "Dark", "year": None, "confidence": "high"}
    rows = plan(show, [{"name": "Dark.S01E02.mkv", "size": GB}], app.library.root, "anime")
    assert rows[0]["dest"] == "anime/Dark/S1/Dark 1x02.mkv"
    no_year = plan({**DUNE, "year": None}, [{"name": "Dune.mkv", "size": GB}], app.library.root, "x")
    assert no_year[0]["dest"] == "x/Dune/Dune.mkv"  # "[]" without a year goes


@pytest.mark.parametrize(
    "values, error",
    [
        ({"movie_template": "{title}"}, "needs a folder, a /"),
        ({"movie_template": "{nope}/{title}"}, "unknown placeholder"),
        ({"episode_template": "{title}/{title} S{season:02}"}, "needs {tag}"),
        ({"shows": "../outside"}, "inside the library"),
    ],
)
def test_bad_layout(values: dict, error: str):
    with pytest.raises(ValueError, match=error):
        app.settings.save({"plugins": {"service.layout": values}})


def test_examples_of_the_defaults():
    config = app.settings.plugin("service", "layout")
    assert examples(config) == {
        "episode": "shows/Dexter - Resurrection (2025) [tmdbid-259909]/Season 02/Dexter - Resurrection (2025) S02E05.mkv",
        "movie": "movies/Dune (2021) [tmdbid-438631]/Dune (2021).mkv",
    }


def test_episode_names(root: Path, monkeypatch: pytest.MonkeyPatch):
    names = {1: "Secrets", 2: "What/Who: Part 1", 3: "Lies"}
    monkeypatch.setattr(tmdb, "episodes", lambda _id, season: names)
    template = app.settings.plugin("service", "layout")["episode_template"] + " - {episode_name}"
    app.settings.save({"plugins": {"service.layout": {"episode_template": template}}})
    show = {"kind": "tv", "id": 1, "title": "Dark", "year": 2017, "confidence": "high"}
    files = ["Dark.S01E01.mkv", "Dark.S01E01.deu.srt", "Dark.S01E02E03.mkv", "Dark.S01E04.mkv"]

    def dests() -> list[str]:
        rows = plan(show, [{"name": f, "size": GB} for f in files], app.library.root)
        return sorted(r["dest"].rsplit("/", 1)[1] for r in rows)

    assert dests() == [
        "Dark (2017) S01E01 - Secrets.deu.srt",
        "Dark (2017) S01E01 - Secrets.mkv",
        "Dark (2017) S01E02-E03 - WhatWho - Part 1 + Lies.mkv",
        "Dark (2017) S01E04.mkv",  # TMDB has no name for it
    ]
    # linked before names were added: a new download replaces that file
    old = root / "media/library/shows/Dark (2017) [tmdbid-1]/Season 01/Dark (2017) S01E01.mkv"
    old.parent.mkdir(parents=True)
    old.touch()
    assert "Dark (2017) S01E01.mkv" in dests()


def test_episode_names_from_tmdb(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.undo()  # the real tmdb.episodes
    found = {
        "episodes": [{"episode_number": 1, "name": "Secrets"}, {"episode_number": 2, "name": "Episode 2"}]
    }
    monkeypatch.setattr(tmdb, "get", lambda path: found)
    assert tmdb.episodes(1, 1) == {1: "Secrets"}

    def missing(path: str):
        raise urllib.error.HTTPError(path, 404, "Not Found", None, None)

    monkeypatch.setattr(tmdb, "get", missing)
    assert tmdb.episodes(1, 9) == {}


def test_folder_rules():
    assert pick_root("tv", ["TV/Anime"], "Nyaa") == "shows"  # no rules by default
    app.settings.save({"path_rules": [{"field": "category", "value": "anime", "path": "anime"}]})
    assert pick_root("tv", ["TV/Anime"], "Nyaa") == "anime"
    assert pick_root("tv", ["TV/HD"], "Nyaa") == "shows" and pick_root("movie", None, None) == "movies"
    app.settings.save({"path_rules": [{"field": "indexer", "value": "nyaa", "path": "/Anime/"}]})
    assert pick_root("movie", [], "Nyaa.si") == "Anime"
    with pytest.raises(ValueError):
        app.settings.save({"path_rules": [{"field": "size", "value": "x", "path": "a"}]})
    with pytest.raises(ValueError):
        app.settings.save({"path_rules": [{"field": "indexer", "value": "x", "path": "../a"}]})


def test_anime_job_and_moving_it(root: Path, monkeypatch: pytest.MonkeyPatch):
    files = [{"name": "Dexter.Resurrection.S02E01.1080p.mkv", "size": GB}]
    downloaded(root, files)
    qbit = FakeQbit({**torrent("abc", 1), "state": "uploading", "progress": 1}, files)
    monkeypatch.setattr(plugins.client(), "_api", qbit)
    app.settings.save({"path_rules": [{"field": "category", "value": "anime", "path": "anime"}]})
    jid = app.actions.add(
        "Dexter.Resurrection.S02E01.1080p", "magnet:?xt=urn:btih:abc", categories=["TV/Anime"]
    )
    app.worker.sync()
    j = app.jobs.get(jid)
    assert j["target"] == "anime" and j["status"] == "linked"
    assert j["linked"][0].startswith("anime/Dexter - Resurrection (2025) [tmdbid-259909]/Season 02/")
    with pytest.raises(ValueError):
        app.actions.rematch(jid, {"target": "elsewhere"})
    app.actions.rematch(jid, {"target": "shows"})  # picked in the review: the files move
    j = app.jobs.get(jid)
    lib = root / "media/library"
    assert j["linked"][0].startswith("shows/") and (lib / j["linked"][0]).exists()
    assert not (lib / "anime/Dexter - Resurrection (2025) [tmdbid-259909]").exists()  # emptied folders go


def test_search_languages(monkeypatch: pytest.MonkeyPatch):
    shawshank = {
        "kind": "movie", "id": 278, "title": "The Shawshank Redemption", "original": "The Shawshank Redemption",
        "year": 1994, "popularity": 50, "poster": None,
    }  # fmt: skip
    monkeypatch.setattr(tmdb, "search", lambda kind, q, year=None: [dict(shawshank)])
    monkeypatch.setattr(
        tmdb, "titles", lambda kind, _id: {"en": shawshank["title"], "de": "Die Verurteilten"}
    )
    asked = []

    def find(self, query, indexer_id):
        asked.append((indexer_id, query))
        if indexer_id == 1 and query == "Die Verurteilten":
            return [Release("Die.Verurteilten.1994.German.1080p.BluRay", "magnet:?de", seeders=5)]
        return [Release("Some.Other.Film.1994.1080p", "magnet:?o", seeders=500)]

    monkeypatch.setattr(
        Prowlarr,
        "indexers",
        lambda self: [{"id": 1, "name": "DE", "language": "de-DE"}, {"id": 2, "name": "EN"}],
    )
    monkeypatch.setattr(Prowlarr, "search", find)
    assert [ix["languages"] for ix in search.indexers()] == [["de", "en"], ["en"]]
    events = []
    search.run("shawshank redemption", lambda e, d: events.append((e, d)))
    assert (1, "Die Verurteilten") in asked and (2, "Die Verurteilten") not in asked
    rows = {r["title"]: r for e, d in events if e == "rows" for r in d}
    scores = {k: s for e, d in events if e == "scores" for k, (s, _) in d.items()}
    german = rows["Die.Verurteilten.1994.German.1080p.BluRay"]
    assert scores.get(german["key"], german["score"]) > scores.get(
        rows["Some.Other.Film.1994.1080p"]["key"], 0
    )  # the German title counts as the title

    # set by hand in Settings: the DE indexer searches in English only
    src = app.settings.get()["sources"][0]
    app.settings.save({"sources": [{**src, "languages": {"1": ["en"], "2": ["xx-bad", "original"]}}]})
    assert app.settings.get()["sources"][0]["languages"] == {"1": ["en"], "2": ["original"]}
    assert [ix["languages"] for ix in search.indexers()] == [["en"], ["original"]]
