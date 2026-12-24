"""A fresh magpie per test in a temp folder, with TMDB, the LLM, Jellyfin and Discord faked."""

import json
from pathlib import Path

import pytest

from magpie import app
from magpie.plugins import search
from magpie.plugins.mediaservers.jellyfin import Jellyfin
from magpie.plugins.services import discord, llm, pigeon, tmdb

GB = 1 << 30


def title(kind: str, id_: int, name: str, year: int, popularity: int) -> dict:
    return {
        "kind": kind,
        "id": id_,
        "title": name,
        "original": "",
        "year": year,
        "popularity": popularity,
        "poster": None,
    }


TMDB = {
    ("tv", "Dexter Resurrection"): [title("tv", 259909, "Dexter: Resurrection", 2025, 90)],
    ("movie", "Dune"): [title("movie", 438631, "Dune", 2021, 80), title("movie", 841, "Dune", 1984, 20)],
}


@pytest.fixture(autouse=True)
def root(tmp_path: Path) -> Path:
    (tmp_path / "media/downloads").mkdir(parents=True)
    (tmp_path / "media/library").mkdir()
    app.init(tmp_path / "data")
    app.settings.save(
        {
            "discord_webhook": "https://discord.com/api/webhooks/1/test",  # faked by `sent`
            "plugins": {
                "service.library": {
                    "downloads": str(tmp_path / "media/downloads"),
                    "library": str(tmp_path / "media/library"),
                }
            },
        }
    )
    search._cache.clear()
    return tmp_path


@pytest.fixture(autouse=True)
def sent(monkeypatch: pytest.MonkeyPatch) -> dict[str, list]:
    """What would have gone to the media server and Discord (straight or through pigeon)."""
    out = {"mediaserver": [], "discord": []}
    monkeypatch.setattr(
        tmdb,
        "search",
        lambda kind, q, year=None: [
            dict(r) for r in TMDB.get((kind, q), []) if not year or r["year"] == year
        ],
    )
    monkeypatch.setattr(tmdb, "seasons", lambda _id: 2)
    monkeypatch.setattr(tmdb, "episodes", lambda _id, season: {})
    monkeypatch.setattr(tmdb, "titles", lambda kind, _id: {})
    monkeypatch.setattr(llm, "guess", lambda text, prompt=None, said=None: None)
    monkeypatch.setattr(Jellyfin, "updated", lambda self, paths, added=True: out["mediaserver"].extend(paths))

    def send(url, card, avatar_url=None):
        out["discord"].append(json.dumps(discord.message(card)))

    monkeypatch.setattr(discord, "send", send)
    monkeypatch.setattr(pigeon, "send", send)
    return out
