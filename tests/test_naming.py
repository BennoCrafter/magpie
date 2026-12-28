from pathlib import Path

import pytest
from conftest import GB

from magpie import app
from magpie.models import Query
from magpie.naming.identify import identify, release_info
from magpie.naming.plan import overall, plan
from magpie.naming.text import safe


def test_identify():
    m = identify("Dexter.Resurrection.S02E05-06.1080p.AMZN.WEB-DL.ITA.ENG.DDP5")
    assert (m["id"], m["season"], m["confidence"], m["score"]) == (259909, 2, "high", 98)
    m = identify("Dune.1080p.WEB")
    assert (m["confidence"], m["score"]) == ("medium", 70) and "no year" in m["reasons"][0]  # two "Dune"s
    assert identify("Dune.2021.2160p")["confidence"] == "high"
    assert identify("Dexter.Resurrection.S07E01.1080p")["confidence"] == "low"  # TMDB knows 2 seasons
    assert identify("Totally.Unknown.Thing.1080p")["id"] is None
    assert safe("Dexter: Resurrection") == "Dexter - Resurrection"


def test_release_info():
    assert release_info("The Mentalist S05 MULTi 1080p AMZN WEB DL REPACK DDP2 0 H264 Ralf")["seasons"] == [5]
    assert release_info("Breaking Bad S01-S05 Complete 1080p")["seasons"] == [1, 2, 3, 4, 5]
    r = release_info("The Mentalist (2011) S4E01-24 WEBRip 1080p HEVC")
    assert r["seasons"] == [4] and len(r["episodes"]) == 24
    assert release_info("Inception.2010.1080p.BluRay")["kind"] == "movie"


def test_padded_query():
    for raw, want in [
        ("xy s9", "xy S09"),
        ("xy season 9", "xy S09"),
        ("xy 9x02", "xy S09E02"),
        ("xy s9e2", "xy S09E02"),
        ("xy S09E02", "xy S09E02"),
        ("inception", "inception"),
    ]:
        assert Query.parse(raw).padded == want


def test_plan(root: Path):
    lib = root / "media/library"
    (lib / "shows/Dexter - Resurrection (2025)/Season 02").mkdir(parents=True)
    pack = "Dexter Resurrection S02 1080p"
    files = [
        {"name": f"{pack}/Dexter.Resurrection.S02E01.1080p.mkv", "size": GB},
        {"name": f"{pack}/Dexter.Resurrection.S02E02.1080p.deu.forced.srt", "size": 50_000},
        {"name": f"{pack}/Sample/sample.mkv", "size": 30 << 20},
        {"name": f"{pack}/Bonus.mkv", "size": GB},
        {"name": f"{pack}/info.nfo", "size": 1000},
    ]
    m = identify("Dexter.Resurrection.S02.1080p")
    rows = {r["name"].split("/")[-1]: r for r in plan(m, files, app.library.root)}
    # reuses the existing old-style folder, names episodes, keeps the subtitle language, skips samples
    assert (
        rows["Dexter.Resurrection.S02E01.1080p.mkv"]["dest"]
        == "shows/Dexter - Resurrection (2025)/Season 02/Dexter - Resurrection (2025) S02E01.mkv"
    )
    assert rows["Dexter.Resurrection.S02E02.1080p.deu.forced.srt"]["dest"].endswith("S02E02.deu.forced.srt")
    assert rows["sample.mkv"]["skip"] and rows["info.nfo"]["skip"]
    assert rows["Bonus.mkv"]["dest"] is None and rows["Bonus.mkv"]["confidence"] == "low"  # no episode number
    assert overall(list(rows.values())) == "low"
    # RARBG packs: two spelled-out English subs per episode in Subs/<episode>/
    ep = f"{pack}/Subs/Dexter.Resurrection.S02E01.1080p"
    subs = [{"name": f"{ep}/{n}_English.srt", "size": 50_000} for n in (2, 3)]
    dests = [r["dest"] for r in plan(m, files[:1] + subs, app.library.root)]
    assert [d.split(" S02")[-1] for d in dests] == ["E01.mkv", "E01.eng.srt", "E01.eng.2.srt"]
    dune = {**identify("Dune.1080p.WEB"), "id": 438631, "year": 2021, "title": "Dune"}
    new = plan(dune, [{"name": "Dune.2021.mkv", "size": GB}], lib)
    assert new[0]["dest"] == "movies/Dune (2021) [tmdbid-438631]/Dune (2021).mkv"


def test_spelling_fix(monkeypatch):
    """TMDB alone finds "Hasta la Morte" for "ri and morte" (through the word "morte"); the LLM knows better."""
    from conftest import title

    from magpie.naming.query import clean_query
    from magpie.plugins.services import llm, tmdb

    found = {
        "morte": [title("movie", 1, "Hasta la Morte", 2024, 1)],
        "Rick and Morty": [title("tv", 60625, "Rick and Morty", 2013, 90)],
    }
    monkeypatch.setattr(tmdb, "search", lambda kind, q, year=None: [dict(r) for r in found.get(q, [])])
    monkeypatch.setattr(llm, "guess", lambda text, prompt=None, said=None: {"title": "Rick and Morty"})
    steps = []
    s = clean_query("ri and morte s9", steps.append)
    assert (s["query"], s["by"], s["matches"][0]["id"]) == ("rick and morty S09", "LLM", 60625)
    assert steps == ["TMDB", "LLM"]  # the search shows who is asked right now
    asked = []
    monkeypatch.setattr(llm, "guess", lambda text, prompt=None, said=None: asked.append(text))
    assert clean_query("Rick and Morty s9") == {
        "query": "rick and morty S09",
        "matches": found["Rick and Morty"],
        "by": "",
        "llm": None,
        "year": "",
    }
    assert asked == []  # a sure TMDB match needs no LLM
    monkeypatch.setattr(llm, "guess", lambda text, prompt=None, said=None: {"title": "The Mandalorian"})
    assert clean_query("zzqxw blorptastic")["by"] == ""  # a guess unlike the search is ignored
    # TMDB already had it first, but the LLM was asked, so the LLM is named
    found["brooklyn 99"] = found["Brooklyn Nine-Nine"] = [title("tv", 48891, "Brooklyn Nine-Nine", 2013, 80)]
    monkeypatch.setattr(llm, "guess", lambda text, prompt=None, said=None: {"title": "Brooklyn Nine-Nine"})
    s = clean_query("brooklyn 99 s8 e5")
    assert (s["query"], s["by"]) == ("brooklyn nine nine S08E05", "LLM")


def test_fuzzy_title_match(monkeypatch):
    """TMDB finds nothing like "ri and morte"; the known titles have it: "ri" starts "rick", "morte" is one typo off."""
    import json
    import time

    from conftest import title

    from magpie import app
    from magpie.naming.query import clean_query
    from magpie.plugins.services import llm, tmdb

    pool = [
        title("tv", 60625, "Rick and Morty", 2013, 90),
        title("movie", 2, "Morte", 1990, 5),
        title("tv", 3, "Riverdale", 2017, 50),
    ]
    (app.settings.file.parent / "titles.json").write_text(json.dumps({"at": time.time(), "titles": pool}))
    monkeypatch.setattr(
        tmdb,
        "search",
        lambda kind, q, year=None: [title("movie", 1, "Hasta la Morte", 2024, 1)] if q == "morte" else [],
    )
    asked = []
    monkeypatch.setattr(llm, "guess", lambda text, prompt=None, said=None: asked.append(text))
    s = clean_query("ri and morte s9")
    assert (s["query"], s["by"], s["matches"][0]["id"]) == ("rick and morty S09", "fuzzy match", 60625)
    assert asked == []


def test_best_match():
    from conftest import title

    from magpie.naming.fuzzy import best_match

    names = [
        "Wizards Beyond Waverly Place", "One Piece", "Black Clover: Sword of the Wizard King", "Breaking Bad", "Tenet",
        "The Furious", "Spider-Man", "The Lord of the Rings", "The Lord of the Rings: The Two Towers", "Goat",
        "How I Met Your Mother", "Seven Seconds", "John Wick", "John Wick: Chapter 2",
    ]  # fmt: skip
    pool = [title("tv", i, n, 2000, 10) for i, n in enumerate(names)]
    for typed, want in {
        "ona piace": "One Piece",
        "brakin bda": "Breaking Bad",
        "spiderman": "Spider-Man",
        "lotr": "The Lord of the Rings",
        "how i met yo mo": "How I Met Your Mother",
        "jhon wik": "John Wick",
        "sevrence sesaon": None,  # nothing close: the LLM's turn
        "tenet 2": None,
        "fast furious": None,
        "zzqxw blorp": None,
        "": None,
    }.items():
        assert (best_match(typed, pool) or {}).get("title") == want, typed
    polar = {**title("movie", 99, "The Polar Express", 2004, 10), "also": ["Der Polarexpress"]}
    assert best_match("dr ploarxpres", [*pool, polar]) == polar  # typed in German


def test_known_titles_list(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    import json

    from magpie.naming import query
    from magpie.plugins.services import tmdb

    def fetch(path, page, language, **params):
        name = path if language == "en" or path != "discover/movie" else f"{path} auf Deutsch"
        r = {"id": page, "name": name, "vote_count": 5, "media_type": "person" if page == 1 else "tv"}
        return {"results": [r if path.startswith("trending") else {**r, "media_type": None}]}

    monkeypatch.setattr(tmdb, "fetch", fetch)
    monkeypatch.setattr(query, "_languages", lambda: ["de"])
    monkeypatch.setattr(
        query, "POOL", (("discover/movie", 1, {}), ("tv/popular", 1, {}), ("trending/all", 2, {}))
    )
    query._refreshing.acquire()
    query._refresh(tmp_path / "titles.json")
    saved = json.loads((tmp_path / "titles.json").read_text())["titles"]
    assert [(t["kind"], t["title"], t["also"]) for t in saved] == [
        ("movie", "discover/movie", ["discover/movie auf Deutsch"]),
        ("tv", "tv/popular", []),
        ("tv", "trending/all", []),
    ]


def test_year_after_the_title(monkeypatch: pytest.MonkeyPatch):
    from conftest import title

    from magpie.naming import query
    from magpie.plugins.services import tmdb

    found = {
        "Klaus 2019": [title("movie", 1, "Klaus Major Heuser Band - Solingen 2019", 2020, 0)],
        "Klaus": [title("movie", 2, "Klaus", 2011, 0), title("movie", 3, "Klaus", 2019, 28)],
        "Dune 1984": [title("movie", 4, "Barbra Streisand: Becoming an Icon 1942–1984", 2017, 1)],
        "Dune": [title("movie", 5, "Dune", 2021, 117), title("movie", 6, "Dune", 1984, 25)],
        "Blade Runner 2049": [title("movie", 7, "Blade Runner 2049", 2017, 42)],
        "1917": [title("movie", 8, "1917", 2019, 17)],
        "The Batman (2022)": [title("movie", 10, "The Batman", 2022, 60)],
        "The Batman": [title("movie", 10, "The Batman", 2022, 60)],
    }
    monkeypatch.setattr(tmdb, "search", lambda kind, q, year=None: [dict(r) for r in found.get(q, [])])
    monkeypatch.setattr(query, "known_titles", lambda: [title("movie", 9, "Inception", 2010, 50)])
    for typed, want in {
        "Klaus 2019": ("klaus 2019", "", 3),
        "Dune (1984)": ("dune 1984", "", 6),  # not the famous one from 2021
        "Blade Runner 2049": ("blade runner 2049", "", 7),
        "1917": ("1917", "", 8),
        "The Batman (2022)": ("the batman 2022", "", 10),
        "incepton 2010": ("inception 2010", "fuzzy match", 9),
    }.items():
        s = query.clean_query(typed)
        assert (s["query"], s["by"], s["matches"][0]["id"]) == want
    # nobody knows better: a concert that happens to have the word isn't the title
    found["Solingen"] = found["Klaus 2019"]
    assert query.clean_query("Solingen")["by"] == ""
