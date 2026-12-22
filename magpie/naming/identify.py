"""Release name -> the TMDB title it is, with a confidence."""

from guessit import guessit

from magpie.naming.text import episodes, first, similar
from magpie.plugins.services import llm, tmdb
from magpie.plugins.services.library import lib


def release_info(title: str) -> dict:
    """Season/episode scope of a search result, by the same parser the download uses."""
    return scope_fields(guessit(title))


def scope_fields(p: dict) -> dict:
    """The scope part of guessit's answer: seasons, episodes, kind, name, year."""
    s = p.get("season")
    seasons = [x for x in (s if isinstance(s, list) else [s]) if isinstance(x, int)]
    return {
        "seasons": seasons,
        "episodes": episodes(p),
        "kind": "tv" if p.get("type") == "episode" else "movie",
        "name": str(first(p.get("title")) or ""),
        "year": p.get("year"),
    }


def identify(name: str) -> dict:
    """Best TMDB match for a release name: {kind, id, title, year, season, confidence, reasons}."""
    p = guessit(name)
    kind = "tv" if p.get("type") == "episode" else "movie"
    title, year, season = first(p.get("title")), p.get("year"), p.get("season")
    season = first(season)
    reasons = []
    m = match(kind, title, year) if title else None
    used_llm = False
    if not m:
        g = llm.guess(name)
        if g:
            used_llm = True
            kind = g["type"] if g.get("type") in ("tv", "movie") else kind
            title, year = g["title"], year or (g.get("year") if isinstance(g.get("year"), int) else None)
            season = (
                season
                if season is not None
                else (g.get("season") if isinstance(g.get("season"), int) else None)
            )
            m = match(kind, title, year)
            reasons.append("guessed by the LLM")
    if not m:
        return {
            "kind": kind,
            "id": None,
            "title": title,
            "year": year,
            "season": season,
            "confidence": "low",
            "score": 0,
            "reasons": reasons + [f"no TMDB match for “{title or name}”"],
        }
    # title similarity 0.7 -> 60, 0.9 -> 85, 1.0 -> 98; every doubt below caps it
    score = min(100.0, max(0.0, 60 + (m["sim"] - 0.7) * 125))
    if used_llm:
        score = min(score, 80)
    if m["sim"] < 0.9:
        reasons.append(f"TMDB title “{m['title']}” differs from “{title}”")
    if year and m["year"] and abs(year - m["year"]) > 1 and kind == "movie":
        score = min(score, 75)
        reasons.append(f"year {year} in the name, TMDB says {m['year']}")
    if not year and m["rivals"]:
        score = min(score, 70)
        reasons.append(f"{m['rivals'] + 1} titles named “{m['title']}” and no year in the name")
    if kind == "tv":
        if season is None:
            reasons.append("no season in the release name (taken from each file)")
        elif season > (seasons := tmdb.seasons(m["id"])):
            score = min(score, 30)
            reasons.append(f"season {season}, but TMDB knows {seasons}")
    return {
        "kind": kind,
        "id": m["id"],
        "title": m["title"],
        "year": m["year"],
        "season": season,
        "confidence": confidence(score),
        "score": round(score),
        "reasons": reasons,
        "poster": m.get("poster"),
    }


def confidence(score: float) -> str:
    return "high" if score >= lib("high") else "medium" if score >= lib("medium") else "low"


def match(kind: str, title: str, year: int | None = None) -> dict | None:
    results = tmdb.search(kind, title, year) or (tmdb.search(kind, title) if year else [])
    if not results:
        return None
    for r in results:
        r["sim"] = max(similar(title, r["title"]), similar(title, r["original"]))
    # a German release name ("Die.Verurteilten") is like the title in some language only
    if max(r["sim"] for r in results[:3]) < 0.9:
        for r in results[:3]:
            try:
                r["sim"] = max([r["sim"], *(similar(title, t) for t in tmdb.titles(kind, r["id"]).values())])
            except Exception:  # TMDB hiccup: the plain comparison stands
                pass
    best = max(results[:10], key=lambda r: (round(r["sim"], 1), r["year"] == year, r["popularity"]))
    best["rivals"] = sum(
        1 for r in results if r is not best and r["sim"] >= 0.9 and r["year"] != best["year"]
    )
    return best


def label(match: dict | None, fallback: str) -> str:
    """ "Dexter - Resurrection (2025) S02" for messages, or the release name when nothing matched."""
    if not (match or {}).get("id"):
        return fallback
    s = f"{match['title']} ({match['year']})" if match.get("year") else match["title"]
    return s + (f" S{match['season']:02d}" if match.get("season") is not None else "")
