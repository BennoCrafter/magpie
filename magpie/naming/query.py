"""Search text -> a clean indexer query: TMDB, then a fuzzy match against known titles, then the LLM."""

import json
import re
import threading
import time
from collections.abc import Callable
from pathlib import Path

from magpie import app
from magpie.models import Query
from magpie.naming.plan import roots
from magpie.naming.text import norm, similar, text_score
from magpie.plugins.services import llm, tmdb
from magpie.plugins.services.library import lib

# TMDB lists the fuzzy match picks from: (path, pages of 20)
POOL = (
    ("tv/top_rated", 25),
    ("movie/top_rated", 25),
    ("tv/popular", 10),
    ("movie/popular", 10),
    ("trending/all/week", 5),
)
POOL_DAYS = 1
_refreshing = threading.Lock()

SURE = 0.8  # a TMDB title at least this close to the search needs no second opinion from the LLM
GUESS_LIKE = 0.5  # the LLM's title must be at least this close to the search


def clean_query(text: str, step: Callable[[str], None] = lambda by: None) -> dict:
    """("dexter resurection s2", ...) -> {"query": "Dexter Resurrection S02", "matches": [...], "by": "TMDB"}.
    TMDB has no typo tolerance, so when it finds nothing like the search ("ri and morte" -> "Hasta la Morte"), the
    search is matched word by word against titles magpie knows (prefixes and one typo allowed: "Rick and Morty"),
    and only then asked to the LLM. by: who fixed the spelling, "" when nothing changed. step: told who is asked now."""
    q = Query.parse(text)
    title, tag = q.title, f" {q.wanted.tag}" if q.wanted else ""
    step("TMDB")
    matches, by = candidates(title), "TMDB"
    if len(title) >= 3 and (not matches or closeness(title, matches[0]) < SURE) and (hit := fuzzy(title)):
        matches, by = [hit] + [m for m in matches if m["id"] != hit["id"]], "fuzzy match"
    elif len(title) >= 3 and (not matches or closeness(title, matches[0]) < SURE) and llm.on():
        step("LLM")
        g = llm.guess(title, llm.SPELL)
        # a guess that looks nothing like the search is made up ("zzqxw" -> "The Mandalorian")
        if g and norm(g["title"]) != norm(title) and similar(title, g["title"]) >= GUESS_LIKE:
            guessed = candidates(g["title"]) or [
                {
                    "kind": "multi",
                    "id": None,
                    "title": g["title"],
                    "original": "",
                    "year": None,
                    "popularity": 0,
                    "poster": None,
                }
            ]
            matches, by = guessed + [m for m in matches if m["id"] not in {x["id"] for x in guessed}], "LLM"
    best = matches[0]["title"] if matches else title
    query = (norm(best) + tag).strip()
    return {"query": query, "matches": matches[:6], "by": by if norm(best) != norm(title) else ""}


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


def fuzzy(title: str) -> dict | None:
    """The known title every word of the search matches best, popular ones first on a tie."""
    scored = [(text_score(title, t["title"]), t["popularity"], t) for t in known_titles()]
    scored = [x for x in scored if x[0] > 0]
    return max(scored, key=lambda x: (round(x[0], 1), x[1]))[2] if scored else None


def known_titles() -> list[dict]:
    """TMDB's top-rated, popular and trending shows and movies (kept a day in data/titles.json, refreshed in the
    background) and what's in the library."""
    file = app.settings.file.parent / "titles.json"
    try:
        saved = json.loads(file.read_text())
    except (FileNotFoundError, ValueError):
        saved = {"at": 0, "titles": []}
    if time.time() - saved["at"] > POOL_DAYS * 86400 and _refreshing.acquire(blocking=False):
        threading.Thread(target=_refresh, args=(file,), daemon=True).start()
    return saved["titles"] + library_titles()


def _refresh(file) -> None:
    try:
        found, seen = [], set()
        for path, pages in POOL:
            for page in range(1, pages + 1):
                kind = path.split("/")[0] if path.split("/")[0] in ("tv", "movie") else None
                for r in tmdb.get(path, page=page).get("results", []):
                    t = tmdb._title(r, r.get("media_type") or kind)
                    if t["kind"] in ("tv", "movie") and (t["kind"], t["id"]) not in seen:
                        seen.add((t["kind"], t["id"]))
                        found.append(t)
        file.write_text(json.dumps({"at": time.time(), "titles": found}))
    except Exception as e:  # no TMDB key or no network: the fuzzy match just knows fewer titles
        print("titles:", e)
    finally:
        _refreshing.release()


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
