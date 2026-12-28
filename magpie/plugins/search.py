"""The search: every indexer is asked on its own, so fast ones show results right away, and the query with typos fixed
runs alongside. Results are merged, deduplicated, recognized and scored here and streamed to the browser as events."""

import dataclasses
import json
import re
import threading
import time
from collections.abc import Callable, Hashable
from concurrent.futures import Future, ThreadPoolExecutor, wait
from typing import Any

from magpie import app, plugins
from magpie.models import Query, Release
from magpie.naming.query import ask_llm, clean_query
from magpie.naming.text import norm
from magpie.plugins.core import Option, register
from magpie.plugins.indexers.base import default_languages
from magpie.plugins.services import llm, tmdb
from magpie.plugins.services.base import Service


@register
class Search(Service):
    name = "search"
    label = "Search behaviour"
    description = "magpie asks every indexer at once and also searches the title with typos fixed."
    section = "search"
    options = (
        Option(
            "cache_minutes",
            "Keep results (min)",
            10,
            "Searching the same thing again within this time reuses the results.",
            min=0,
        ),
        Option(
            "fix_spelling",
            "Also search the fixed spelling",
            True,
            "TMDB, and the LLM if needed, guess the title you meant.",
        ),
        Option(
            "parallel",
            "Requests at once",
            8,
            "How many indexers are asked at the same time. Lower it if your VPN or Prowlarr struggles.",
            min=1,
            max=32,
            more=True,
        ),
    )


NOTHING_YET = 4  # seconds without any result before the LLM is asked for another spelling

_cache, _cache_lock = {}, threading.Lock()


def cached(key: Hashable, fn: Callable[[], Any], seconds: float) -> Any:
    with _cache_lock:
        hit = _cache.get(key)
        if hit and hit[0] > time.time():
            return hit[1]
    value = fn()
    if value == []:
        return value  # an empty answer is often a hiccup (indexer down, VPN DNS); ask again next time
    with _cache_lock:
        _cache[key] = (time.time() + seconds, value)
        for k in [k for k, v in _cache.items() if v[0] < time.time()]:
            del _cache[k]
    return value


def forget_indexers() -> None:
    with _cache_lock:
        for k in [k for k in _cache if isinstance(k, tuple) and k[0] == "indexers"]:
            del _cache[k]


def setting(key: str) -> Any:
    return plugins.get("service", "search").opt(key)


def indexers(include_off: bool = False) -> list[dict]:
    """The indexers of all sources that are on: {id: "source:indexer", name, source, languages, off?, error?}. Kept
    for the minutes set in Settings; a source that can't be reached shows as one entry with its error."""

    def ask() -> list[dict]:
        out = []
        for src in plugins.sources():
            try:
                found = src.indexers()
            except Exception as e:
                out.append({"id": f"{src.id}:-", "name": src.title, "source": src.id, "error": str(e)})
                continue
            for ix in found:
                entry = {
                    "id": f"{src.id}:{ix['id']}",
                    "name": ix["name"],
                    "source": src.id,
                    "index": ix["id"],
                    "languages": src.languages.get(str(ix["id"])) or default_languages(ix.get("language")),
                }
                out.append({**entry, "off": True} if ix["id"] in src.disabled else entry)
        return out

    key = ("indexers", json.dumps(app.settings.get()["sources"], sort_keys=True))
    found = cached(key, ask, app.settings.get()["indexer_minutes"] * 60)
    return found if include_off else [ix for ix in found if not ix.get("off")]


def suggest(text: str, step: Callable[[str], None] = lambda by: None, fresh: bool = False) -> dict:
    key = ("suggest", text.lower())
    if fresh:
        _cache.pop(key, None)
    s = cached(key, lambda: clean_query(text, step), setting("cache_minutes") * 60)
    if s["llm"] and s["llm"]["error"]:
        _cache.pop(key, None)  # ask again next time
    return s


def releases(query: str, ix: dict) -> list[Release]:
    """One indexer's answer, recognized; cached, so callers get copies to score."""

    def fetch() -> list[Release]:
        src = next(s for s in plugins.sources() if s.id == ix["source"])
        found = src.search(query, ix["index"])
        for r in found:
            for rec in plugins.active("recognizer"):
                r.meta.update(rec.recognize(r.title))
        return found

    found = cached(("search", query.lower(), ix["id"]), fetch, setting("cache_minutes") * 60)
    return [dataclasses.replace(r, meta=dict(r.meta), via=ix["id"]) for r in found]


def run(text: str, emit: Callable[[str, Any], None], fresh: bool = False) -> None:
    """Events: start {wanted}, indexers [..], status {id, count, error, pending}, rows [release], scores {key: [score,
    fits]} (after the fixed spelling changed the ranking), checking {by} (who checks the spelling now, "" once done),
    llm {text, error} (what it answered, if asked), fixed {query, title, by} (also searched), log {at, text, kind},
    done {}. fresh: check the spelling anew instead of reusing the last answer."""
    query = Query.parse(text.strip())
    if not query.text:
        raise ValueError("empty search")
    started, lock = time.time(), threading.Lock()
    rows: dict[str, Release] = {}
    rank = [
        query
    ]  # the spellings the results are ranked by, the best counts: the fixed one, titles in other languages
    scorers, want = plugins.active("scorer"), query.wanted
    status: dict[str, dict] = {}

    def log(line: str, kind: str = "info") -> None:
        emit("log", {"at": round((time.time() - started) * 1000), "text": line, "kind": kind})

    def score(r: Release) -> None:
        r.score = round(max(sum(s.score(r, q) for s in scorers) for q in rank), 3)
        r.fits = not want or want.covers(r.meta.get("seasons") or [], r.meta.get("episodes") or [])

    asked: list[Future] = []
    sent: dict[str, set[str]] = {}  # indexer id -> queries already asked

    def ask(q: str, ix: dict) -> None:
        with lock:
            if q.lower() in sent.setdefault(ix["id"], set()):
                return
            sent[ix["id"]].add(q.lower())
        asked.append(pool.submit(fetch, q, ix))

    def fetch(q: str, ix: dict) -> None:
        st = status[ix["id"]]
        with lock:
            st["pending"] += 1
            emit("status", {"id": ix["id"], **st})
        try:
            found = releases(q, ix)
            with lock:
                fresh = []
                for r in found:
                    kept = rows.get(r.key)
                    if not kept or kept.seeders < r.seeders:
                        score(r)
                        rows[r.key] = r
                        fresh.append(r)
                st["count"] += len(found)
                emit("rows", [r.to_json() for r in fresh])
                log(
                    f"{ix['name']} answered “{q}”: {len(found)} results, {len(fresh)} new",
                    "ok" if found else "info",
                )
        except Exception as e:
            with lock:
                if not st["count"]:
                    st["error"] = str(e)
                log(f"{ix['name']} failed: {e}", "error")
        with lock:
            st["pending"] -= 1
            emit("status", {"id": ix["id"], **st})

    def respell(q: str, best: dict | None, by: str, year: str = "") -> None:
        """Search the fixed spelling too, and rank by it."""
        log(f"Fixed the spelling ({by}): also searching “{q}”")
        # with the episode asked for, as the search ran with it: "Brooklyn Nine-Nine S01E02"
        title = " ".join([best["title"], *filter(None, [year, want.tag if want else ""])]) if best else q
        emit("fixed", {"query": q, "title": title, "by": by})
        with lock:
            rank[0] = Query.parse(q)
            for r in rows.values():
                score(r)
            emit("scores", {k: [r.score, r.fits] for k, r in rows.items()})
        for ix in ixs:
            ask(q, ix)

    def llm_answered(answer: dict) -> None:
        emit("llm", answer)
        log(f"The LLM answered: {answer['text']}", "error" if answer["error"] else "info")

    emit("start", {"wanted": want.label if want else ""})
    log(f"Searching for “{query.text}”")
    every = indexers()
    status.update({ix["id"]: {"count": 0, "error": ix.get("error"), "pending": 0} for ix in every})
    emit("indexers", every)
    for ix in every:
        if ix.get("error"):
            emit("status", {"id": ix["id"], **status[ix["id"]]})
            log(f"{ix['name']} failed: {ix['error']}", "error")
    ixs = [ix for ix in every if not ix.get("error")]
    log(f"Asking {', '.join(ix['name'] for ix in ixs) or 'no indexers'}")
    with ThreadPoolExecutor(setting("parallel")) as pool:
        for ix in ixs:
            ask(query.padded, ix)
        # titles in other languages need the TMDB title too
        other = any(lang != "en" for ix in ixs for lang in ix["languages"])
        # a typo finds nothing on the indexers, so also send the cleaned-up query
        s = {"query": "", "matches": [], "llm": None}
        if setting("fix_spelling") or other:
            try:
                s = suggest(query.text, lambda by: emit("checking", {"by": by}), fresh)
            except Exception as e:
                log(f"Couldn't check the spelling: {e}", "error")
            emit("checking", {"by": ""})
            if s["llm"]:
                llm_answered(s["llm"])
            best = next((m for m in s["matches"] if m["id"]), None)
            if best:
                log(f"Guessed the title: {best['title']}" + (f" ({best['year']})" if best["year"] else ""))
            if not setting("fix_spelling"):
                pass
            elif not s["query"] or s["query"].lower() == query.padded.lower():
                log("No other spelling to search")
            elif norm(s["query"]) == norm(
                query.padded
            ):  # "Dexter: Resurrection": trackers often drop the colon
                log(f"Also searching without punctuation: “{s['query']}”")
                for ix in ixs:
                    ask(s["query"], ix)
            else:
                respell(s["query"], best, s.get("by") or "TMDB", s.get("year", ""))
            if best and other:
                try:
                    titles = tmdb.titles(best["kind"], best["id"])
                except Exception as e:
                    titles = {}
                    log(f"Couldn't get the title in other languages: {e}", "error")
                tag = f" {want.tag}" if want else ""
                for ix in ixs:
                    for lang in ix["languages"]:
                        if lang == "en" or not titles.get(lang):
                            continue
                        # umlauts and accents stay: trackers spell "Fünf Freunde" with them
                        q = " ".join(re.sub(r"[^\w]+", " ", titles[lang]).split()) + tag
                        if q.lower() not in sent.get(ix["id"], set()):
                            log(f"Asking {ix['name']} in its language ({lang}): “{q}”")
                            with lock:
                                if Query.parse(q).title.lower() not in {x.title.lower() for x in rank}:
                                    rank.append(Query.parse(q))
                            ask(q, ix)
                with lock:
                    for r in rows.values():
                        score(r)
                    emit("scores", {k: [r.score, r.fits] for k, r in rows.items()})
        # still nothing: the spelling looked fine or was fixed wrong. The LLM is asked without waiting for slow indexers
        if setting("fix_spelling") and llm.on() and not s["llm"]:
            wait(asked, timeout=NOTHING_YET)
            if not rows:
                emit("checking", {"by": "LLM"})
                guessed, answer = ask_llm(query.title)
                emit("checking", {"by": ""})
                if answer:
                    llm_answered(answer)
                if guessed:
                    q = f"{norm(guessed[0]['title'])} {want.tag if want else ''}".strip()
                    if q.lower() not in {x for qs in sent.values() for x in qs}:
                        respell(q, guessed[0], "LLM")
    hidden = sum(not r.fits for r in rows.values())
    log(f"Done: {len(rows)} releases" + (f", {hidden} from other seasons hidden" if hidden else ""), "ok")
    emit("done", {})
