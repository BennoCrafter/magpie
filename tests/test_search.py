"""Recognizers, scorers and the season fit; the browser only filters and sorts what these produce."""

import threading

import pytest

from magpie import plugins
from magpie.models import Query, Release, Wanted
from magpie.naming.identify import release_info
from magpie.naming.text import text_score
from magpie.plugins import search
from magpie.plugins.indexers.prowlarr import Prowlarr
from magpie.plugins.services import llm


def recognize(title: str) -> dict:
    return {
        **plugins.get("recognizer", "languages").recognize(title),
        **plugins.get("recognizer", "guessit").recognize(title),
    }


def test_text_score():
    items = [
        "The.Lord.of.the.Rings.2001/",
        "Lord.of.War.2005/",
        "Inception (2010)/",
        "Interstellar.2014/",
        "Amélie (2001)/",
    ]

    def best(q):
        return max((n for n in items if text_score(q, n) > 0), key=lambda n: text_score(q, n))

    assert best("lord rings") == items[0]
    assert best("inceptoin") == items[2]  # typo
    assert best("lotr") == items[0]  # scattered letters
    assert best("amelie") == items[4]  # accents
    assert text_score("xyzq", "Inception") == 0


def test_recognizers():
    r = recognize("The Mentalist (2011) S4E01-24 WEBRip 1080p HEVC AAC ITA ENG SUB ENG ITA Lullozzo")
    assert [r["scope"], r["res"], r["codec"], r["source"], r["audio"], r["subs"], r["group"]] == [
        "S04 · E1–24", "1080p", "x265", "WEBRip", ["IT", "EN"], ["EN", "IT"], "Lullozzo"
    ]  # fmt: skip
    r = recognize("Dexter.Resurrection.S02E05.Out.of.the.Past.1080p.WEBRip.10Bit.DDP5.1.x265-NeoNoir")
    assert [r["scope"], r["source"], r["group"], r["audio"]] == ["S02 · E05", "WEBRip", "NeoNoir", []]
    r = recognize("Dexter Resurrection S02 AMZN DV HDR WEB DL 2160p German")
    assert [r["scope"], r["res"], r["hdr"], r["source"], r["audio"]] == [
        "Season 2",
        "2160p",
        "DV",
        "WEB-DL",
        ["DE"],
    ]
    r = recognize("Some Korean Drama E01 720p ENG SUB")
    assert [r["audio"], r["subs"]] == [["KO"], ["EN"]]  # Korean audio, English subtitles
    r = recognize("Breaking Bad S01-S05 Complete 1080p BluRay x264 ESub")
    assert [r["scope"], r["source"], r["subs"]] == ["Seasons 1–5", "BluRay", ["EN"]]
    assert recognize("Inception.2010.1080p.BluRay.x264-SPARKS")["scope"] == "Movie"
    assert recognize("Movie 2020 HDCAM x264")["source"] == "CAM"
    assert recognize("The Mentalist S04E24 HDTV NL Subs StRaLa")["subs"] == ["NL"]
    assert recognize("It Follows 2014 1080p")["audio"] == []
    r = recognize("Movie.2019.1080p.BluRay.REMUX.AVC-GRP")
    assert [r["source"], r["codec"], r["group"]] == ["Remux", "x264", "GRP"]
    assert recognize("Movie.2019.DVDRip.x264")["source"] == "DVD"
    r = recognize("Show.S01.HDR10.2160p.WEB-DL.H265-GRP")
    assert [r["hdr"], r["res"], r["source"]] == ["HDR", "2160p", "WEB-DL"]
    assert recognize("Show S01 2160p x264 MULTi")["audio"] == ["MULTI"]
    assert recognize("Show S01 1080p WEB Rip x264")["source"] == "WEBRip"  # with a space too


def test_wanted():
    assert Wanted.parse("Mentalist S6") == Wanted(6) and Wanted.parse("dexter s02e05") == Wanted(2, 5)
    assert Wanted.parse("dexter season 3") == Wanted(3) and Wanted.parse("inception") is None
    w6, w6e3 = Wanted(6), Wanted(6, 3)
    assert not w6.covers([5], []) and w6.covers([6], [])
    assert w6e3.covers([1, 2, 3, 4, 5, 6, 7], [])  # complete series
    assert w6e3.covers([6], [])  # season pack
    assert not w6e3.covers([6], [4]) and w6.covers([], [])  # unknown: keep


def ranked(text, rows):
    q, scorers = Query.parse(text), plugins.active("scorer")
    return sorted(rows, key=lambda r: -sum(s.score(r, q) for s in scorers))


def rel(title, seeders, **meta):
    return Release(title, "magnet:", seeders=seeders, meta={"name": release_info(title)["name"], **meta})


def test_best_match():
    pool = [
        rel("Murder Obsession (1981) [720p] [BluRay]", 0),
        rel("Fatal.Obsession.2019.1080p.WEB", 200),
        rel("Obsession.1976.1080p.BluRay", 5),
        rel("Obsession 2023 S01 1080p WEB", 50),
    ]
    assert [r.title for r in ranked("obsession", pool)] == [
        "Obsession 2023 S01 1080p WEB",
        "Obsession.1976.1080p.BluRay",
        "Fatal.Obsession.2019.1080p.WEB",
        "Murder Obsession (1981) [720p] [BluRay]",
    ]
    assert ranked("obsesion", pool)[0].title == "Obsession 2023 S01 1080p WEB"  # a typo still finds the title
    assert (
        ranked("obsession s1", pool)[0].title == "Obsession 2023 S01 1080p WEB"
    )  # the season isn't in the title
    assert ranked("", pool)[0].seeders == 200  # no title: by health


def test_season_scope():
    rm = [
        rel("Rick.and.Morty.S09E02.1080p.x265-ELiTE", 5000, seasons=[9], episodes=[2]),
        rel("Rick and Morty (2013) S09 (1080p Bluray x265)", 171, seasons=[9], episodes=[]),
        rel("Rick and Morty (2013) S01 S09 (1080p Bluray x265)", 43, seasons=[1, 9], episodes=[]),
    ]
    assert ranked("rick and morty s9", rm)[0] is rm[1]  # the season pack first
    assert ranked("rick and morty s9e2", rm)[0] is rm[0]  # the asked episode first


def test_filter_definition():
    lang = plugins.get("filter", "language").definition()
    assert lang["field"] == "audio" and lang["always"] == ["MULTI"] and ("DE", "DE") in lang["choices"]


@pytest.fixture
def two_indexers(monkeypatch: pytest.MonkeyPatch) -> threading.Event:
    """One indexer that only knows "Breaking Bad", and one that hangs until the event is set."""
    answer = threading.Event()

    def find(self, query, indexer_id):
        if indexer_id == 2:
            answer.wait(5)
        return [Release("Breaking.Bad.S01.1080p", "magnet:?b", seeders=5)] if query == "breaking bad" else []

    monkeypatch.setattr(
        Prowlarr, "indexers", lambda self: [{"id": 1, "name": "A"}, {"id": 2, "name": "Slow"}]
    )
    monkeypatch.setattr(Prowlarr, "search", find)
    monkeypatch.setattr(search, "NOTHING_YET", 0.1)
    return answer


def test_llm_does_not_wait_for_a_slow_indexer(monkeypatch: pytest.MonkeyPatch, two_indexers: threading.Event):
    wrong = {"query": "brain dead", "matches": [], "by": "fuzzy match", "llm": None}
    monkeypatch.setattr(search, "clean_query", lambda text, step: wrong)

    def guess(text, prompt=None, said=None):
        assert not two_indexers.is_set()
        said({"text": "Breaking Bad", "error": False})
        return {"title": "Breaking Bad"}

    monkeypatch.setattr(llm, "guess", guess)
    events = []

    def emit(event, data):
        events.append((event, data))
        if event == "rows" and data:
            two_indexers.set()  # the results are there before the slow one answers

    search.run("brakin bda", emit)
    assert [d["by"] for e, d in events if e == "fixed"] == ["fuzzy match", "LLM"]
    assert ("llm", {"text": "Breaking Bad", "error": False}) in events
    assert [r["title"] for e, d in events if e == "rows" for r in d][0] == "Breaking.Bad.S01.1080p"


def test_punctuation_is_no_typo(monkeypatch: pytest.MonkeyPatch, two_indexers: threading.Event):
    two_indexers.set()
    clean = {"query": "breaking bad", "matches": [], "by": "", "llm": None}
    monkeypatch.setattr(search, "clean_query", lambda text, step: clean)
    events = []
    search.run("Breaking: Bad", lambda e, d: events.append((e, d)))
    assert not [d for e, d in events if e == "fixed"]
    assert [d for e, d in events if e == "rows" and d]  # still searched without the colon
