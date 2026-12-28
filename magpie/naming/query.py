"""Search text -> a clean indexer query: TMDB, then a fuzzy match against known titles, then the LLM."""

import json
import re
import threading
import time
from collections.abc import Callable
from pathlib import Path

from magpie import app
from magpie.models import Query
from magpie.naming.fuzzy import best_match
from magpie.naming.plan import roots
from magpie.naming.text import norm, similar
from magpie.plugins.services import llm, tmdb
from magpie.plugins.services.library import lib

# TMDB lists the fuzzy match picks from: (path, pages of 20, parameters)
POOL = (
    ("discover/movie", 250, {"sort_by": "vote_count.desc"}),
    ("discover/tv", 150, {"sort_by": "vote_count.desc"}),
    ("tv/popular", 10, {}),
    ("movie/popular", 10, {}),
    ("trending/all/week", 5, {}),
)
POOL_DAYS = 7  # new titles are found by TMDB itself; the list is only for typos
POOL_KEY = f"{POOL} in every language"  # a list saved in another form is made anew
_refreshing = threading.Lock()

YEAR = re.compile(r"(.+?)\s*\(?\b((?:19|20)\d\d)\)?")  # a title, then a year
SURE = 0.8  # a TMDB title at least this close to the search needs no second opinion from the LLM
GUESS_LIKE = 0.5  # the LLM's title must be at least this close to the search


def clean_query(text: str, step: Callable[[str], None] = lambda by: None) -> dict:
    """("dexter resurection s2", ...) -> {"query": "dexter resurrection S02", "matches": [...], "by": "TMDB",
    "llm": None, "year": ""}. TMDB has no typo tolerance, so when it finds nothing like the search ("ri and morte" ->
    "Hasta la Morte"), the search is compared with the titles magpie knows ("Rick and Morty"), and only then asked to
    the LLM. by: who fixed the spelling, "" when nothing changed. llm: what it answered, {text, error}, None when it
    wasn't asked. year: the release year typed after the title. step: told who is asked now."""
    q = Query.parse(text)
    title, year, tag, answer = q.title, "", f" {q.wanted.tag}" if q.wanted else "", None
    step("TMDB")
    matches, by, sure = known_match(title)
    # "Klaus 2019"; in "Blade Runner 2049" it belongs to the title
    if (m := YEAR.fullmatch(title)) and not (sure and m[2] in norm(matches[0]["title"]).split()):
        title, year = m[1], m[2]
        matches, by, sure = known_match(title, int(year))
    if not sure and len(title) >= 3 and llm.on():
        step("LLM")
        guessed, answer = ask_llm(title)
        if guessed:
            matches, by = guessed + [m for m in matches if m["id"] not in {x["id"] for x in guessed}], "LLM"
    best = matches[0]["title"] if matches else title
    # an unknown title that only happens to have the words in it is no better spelling
    if (
        by == "TMDB"
        and matches
        and matches[0]["popularity"] < 1
        and closeness(title, matches[0]) < GUESS_LIKE
    ):
        best = title
    return {
        "query": " ".join(f"{norm(best)} {year}{tag}".split()),
        "matches": matches[:6],
        "by": by if norm(best) != norm(title) else "",
        "llm": answer,
        "year": year,
    }


def known_match(title: str, year: int | None = None) -> tuple[list[dict], str, bool]:
    """(titles, best first; who found them; whether the best is surely what was meant), from TMDB or the known titles."""
    matches = candidates(title)
    if year:  # of the titles spelled like this, the one from that year: "Dune 1984"
        matches.sort(key=lambda m: (closeness(title, m) < SURE, abs((m["year"] or 0) - year) > 1))
    if matches and closeness(title, matches[0]) >= SURE:
        return matches, "TMDB", True
    if len(title) >= 3 and (hit := best_match(title, known_titles())):
        return [hit] + [m for m in matches if m["id"] != hit["id"]], "fuzzy match", True
    return matches, "TMDB", False


def ask_llm(title: str) -> tuple[list[dict], dict | None]:
    """The titles the LLM thinks were meant, [] when it knows no better, and what it answered."""
    said = []
    g = llm.guess(title, llm.SPELL, said=said.append)
    answer = said[0] if said else None
    # a guess that looks nothing like the search is made up ("zzqxw" -> "The Mandalorian")
    if not g or norm(g["title"]) == norm(title) or similar(title, g["title"]) < GUESS_LIKE:
        return [], answer
    unknown = {
        "kind": "multi",
        "id": None,
        "title": g["title"],
        "original": "",
        "year": None,
        "popularity": 0,
        "poster": None,
    }
    return candidates(g["title"]) or [unknown], answer


def closeness(title: str, match: dict) -> float:
    return max(similar(title, match["title"]), similar(title, match["original"]))


def candidates(title: str) -> list[dict]:
    """TMDB results for a possibly misspelled title, best guess first."""
    if not norm(title):
        return []
    found = tmdb.search("multi", title)
    if not found:  # TMDB has no typo tolerance: try the words alone and keep what resembles the whole
        for word in sorted(set(norm(title).split()), key=len, reverse=True):
            if len(word) >= 4:
                found += [r for r in tmdb.search("multi", word) if similar(title, r["title"]) >= 0.6]
    seen, out = set(), []
    for r in sorted(
        found,
        key=lambda r: (
            -round(max(similar(title, r["title"]), similar(title, r["original"])), 1),
            -r["popularity"],
        ),
    ):
        if (r["kind"], r["id"]) not in seen:
            seen.add((r["kind"], r["id"]))
            out.append(r)
    return out


def known_titles() -> list[dict]:
    """The shows and movies most people voted for on TMDB, and its popular and trending ones (kept a week in data/titles.json, refreshed in the
    background) and what's in the library."""
    file = app.settings.file.parent / "titles.json"
    try:
        saved = json.loads(file.read_text())
    except (FileNotFoundError, ValueError):
        saved = {"at": 0, "titles": []}
    old = time.time() - saved["at"] > POOL_DAYS * 86400 or saved.get("pool") != POOL_KEY
    if old and _refreshing.acquire(blocking=False):
        threading.Thread(target=_refresh, args=(file,), daemon=True).start()
    return saved["titles"] + library_titles()


def _refresh(file) -> None:
    try:
        found = {}  # (kind, id) -> title
        for lang in ["en", *_languages()]:
            for path, pages, params in POOL:
                kind = next(
                    (k for k in ("tv", "movie") if k in path.split("/")), None
                )  # trending: each its own
                for page in range(1, pages + 1):
                    for r in tmdb.fetch(path, page=page, language=lang, **params).get("results", []):
                        t = tmdb._title(r, r.get("media_type") or kind)
                        if t["kind"] not in ("tv", "movie") or not t["title"]:
                            continue
                        known = found.setdefault(
                            (t["kind"], t["id"]), {**t, "votes": r.get("vote_count") or 0, "also": []}
                        )
                        if t["title"] not in (known["title"], *known["also"]):
                            known["also"].append(t["title"])
        saved = {"at": time.time(), "pool": POOL_KEY, "titles": list(found.values())}
        file.write_text(json.dumps(saved))
    except Exception as e:  # no TMDB key or no network: the fuzzy match just knows fewer titles
        print("titles:", e)
    finally:
        _refreshing.release()


def _languages() -> list[str]:
    """The languages indexers are searched in besides English: people type those titles too ("Der Polarexpress")."""
    from magpie.plugins.search import indexers  # it imports this module

    return sorted({lang for ix in indexers() for lang in ix.get("languages", [])} - {"en", "original"})


def library_titles() -> list[dict]:
    """Shows and movies already in the library, from their folder names ("Title (2013) [tmdbid-60625]")."""
    out = []
    for sub in roots():
        # shortcut: a rule's folder (anime) counts as shows; read the kind from the folder if anime movies mismatch
        kind = "movie" if sub == lib("movies") else "tv"
        folder = Path(lib("library")) / sub
        for d in sorted(folder.iterdir()) if folder.is_dir() else []:
            m = re.match(r"(.+?)(?: \((\d{4})\))?(?: \[tmdbid-(\d+)\])?$", d.name)
            if d.is_dir() and m:
                out.append(
                    {
                        "kind": kind,
                        "id": int(m[3]) if m[3] else None,
                        "title": m[1],
                        "original": "",
                        "year": int(m[2]) if m[2] else None,
                        "popularity": 1000,
                        "poster": None,
                    }
                )
    return out
