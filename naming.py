"""Names: search text -> clean query, release name -> TMDB match with a confidence, torrent files -> library paths."""

import difflib
import re
import unicodedata
from pathlib import Path

from guessit import guessit

from services import llm, tmdb

VIDEO = {".mkv", ".mp4", ".avi", ".m4v", ".mov", ".ts", ".wmv", ".webm"}
SUBS = {".srt", ".ass", ".ssa", ".sub", ".idx", ".vtt"}
MIN_VIDEO = 50 << 20  # smaller videos are samples or trailers
EXTRA_DIRS = {"sample", "samples", "extras", "featurettes", "behind the scenes", "deleted scenes", "trailers"}
RANK = {"low": 0, "medium": 1, "high": 2}
HIGH, MEDIUM = 85, 60  # match score thresholds of the confidence labels
EP_TOKEN = re.compile(r"\b(?:s(\d{1,2})(?:\s*e(\d{1,3}))?|season\s*(\d{1,2})|(\d{1,2})x(\d{2}))\b", re.I)


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s.replace("&", " and ")).strip()


def similar(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, norm(a), norm(b)).ratio()


def safe(name: str) -> str:
    """Folder/file name Jellyfin and macOS both accept: "Dexter: Resurrection" -> "Dexter - Resurrection"."""
    name = name.replace(": ", " - ").replace(":", "-")
    return re.sub(r'[<>"/\\|?*\x00-\x1f]', "", name).strip(" .")


def first(v: object) -> object:
    return v[0] if isinstance(v, list) else v


def episodes(p: dict) -> list[int]:
    e = p.get("episode")
    return [x for x in (e if isinstance(e, list) else [e]) if isinstance(x, int)]


def release_info(title: str) -> dict:
    """Season/episode scope of a search result, by the same parser the download uses."""
    p = guessit(title)
    s = p.get("season")
    seasons = [x for x in (s if isinstance(s, list) else [s]) if isinstance(x, int)]
    return {
        "seasons": seasons,
        "episodes": episodes(p),
        "kind": "tv" if p.get("type") == "episode" else "movie",
        "name": str(first(p.get("title")) or ""),
        "year": p.get("year"),
    }


# --- search: user text -> clean indexer query ---


def clean_query(text: str) -> dict:
    """("dexter resurection s2", ...) -> {"query": "Dexter Resurrection S02", "matches": [...]} using TMDB, then the LLM."""
    m = EP_TOKEN.search(text)
    title = (EP_TOKEN.sub(" ", text) if m else text).strip()
    tag = ""
    if m:
        season = int(m[1] or m[3] or m[4])
        ep = m[2] or m[5]
        tag = f" S{season:02d}" + (f"E{int(ep):02d}" if ep else "")
    matches = candidates(title)
    if not matches and len(title) >= 3:
        g = llm.guess(title, llm.SPELL)
        if g:
            matches = candidates(g["title"]) or [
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
    best = matches[0]["title"] if matches else title
    return {"query": (norm(best) + tag).strip(), "matches": matches[:6]}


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


# --- identify a release ---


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
    }


def confidence(score: float) -> str:
    return "high" if score >= HIGH else "medium" if score >= MEDIUM else "low"


def match(kind: str, title: str, year: int | None = None) -> dict | None:
    results = tmdb.search(kind, title, year) or (tmdb.search(kind, title) if year else [])
    if not results:
        return None
    for r in results:
        r["sim"] = max(similar(title, r["title"]), similar(title, r["original"]))
    best = max(results[:10], key=lambda r: (round(r["sim"], 1), r["year"] == year, r["popularity"]))
    best["rivals"] = sum(
        1 for r in results if r is not best and r["sim"] >= 0.9 and r["year"] != best["year"]
    )
    return best


# --- torrent files -> library paths ---


def show_folder(root: Path, m: dict) -> str:
    """Existing folder for this title (by tmdb id or "Title (Year)"), else a new id-tagged one."""
    base = base_name(m)
    if root.is_dir():
        for d in sorted(root.iterdir()):
            plain = norm(re.sub(r"\[[^\]]*\]", "", d.name))
            if d.is_dir() and (f"[tmdbid-{m['id']}]" in d.name or plain in (norm(base), norm(m["title"]))):
                return d.name
    return f"{base} [tmdbid-{m['id']}]"


def base_name(m: dict) -> str:
    return f"{safe(m['title'])} ({m['year']})" if m.get("year") else safe(m["title"] or "")


def sub_lang(path: Path) -> str:
    """Language/forced tail of a subtitle, e.g. "...x265-NeoNoir.deu.forced.srt" -> ".deu.forced"."""
    if path.suffix.lower() not in SUBS:
        return ""
    return re.search(r"((?:\.[a-z]{2,3})?(?:\.forced|\.sdh)?)$", path.stem, re.I)[1].lower()


def episode_tag(season: int, eps: list[int]) -> str:
    return f"S{season:02d}" + "-".join(f"E{e:02d}" for e in eps)


def episode_dest(folder: str, base: str, season: int, eps: list[int], lang: str, ext: str) -> str:
    return f"shows/{folder}/Season {season:02d}/{base} {episode_tag(season, eps)}{lang}{ext}"


def plan(m: dict, files: list[dict], library: Path | str) -> list[dict]:
    """One row per torrent file: {name, size, dest (relative to library) or None, skip, confidence, reason}."""
    rows, used = [], set()
    tv = m["kind"] == "tv"
    root = Path(library) / ("shows" if tv else "movies")
    folder = show_folder(root, m) if m.get("id") else None
    base = base_name(m) if folder else ""
    videos = [f for f in files if Path(f["name"]).suffix.lower() in VIDEO]
    biggest = max(videos, key=lambda f: f["size"], default=None)
    for f in sorted(files, key=lambda f: f["name"]):
        path = Path(f["name"])
        ext = path.suffix.lower()
        row = {
            "name": f["name"],
            "size": f["size"],
            "dest": None,
            "skip": None,
            "confidence": m["confidence"],
            "reason": None,
        }
        rows.append(row)
        if ext not in VIDEO | SUBS:
            row["skip"] = "not a video"
            continue
        if ext in VIDEO and (
            f["size"] < MIN_VIDEO
            or EXTRA_DIRS & {p.lower() for p in path.parts[:-1]}
            or "sample" in path.stem.lower().split(".")
        ):
            row["skip"] = "sample or extra"
            continue
        if not folder:
            row["confidence"], row["reason"] = "low", "no TMDB match"
            continue
        lang = sub_lang(path)
        if tv:
            p = guessit(f["name"])
            season = first(p.get("season")) if p.get("season") is not None else m.get("season")
            eps = episodes(p)
            if season is None or not eps:
                row["confidence"], row["reason"] = "low", "no season/episode number in the file name"
                continue
            row["season"], row["episodes"] = season, eps
            dest = episode_dest(folder, base, season, eps, lang, ext)
        else:
            if ext in VIDEO and f is not biggest:
                row["skip"] = "extra (not the main video)"
                continue
            dest = f"movies/{folder}/{base}{lang}{ext}"
        if dest in used:
            row["confidence"], row["reason"] = "low", "another file maps to the same episode"
            continue
        used.add(dest)
        row["dest"] = dest
    return rows


def overall(rows: list[dict]) -> str:
    linked = [r for r in rows if not r["skip"]]
    if not any(r["dest"] for r in linked):
        return "low"
    return min((r["confidence"] for r in linked), key=RANK.get, default="low")


def label(match: dict | None, fallback: str) -> str:
    """ "Dexter - Resurrection (2025) S02" for messages, or the release name when nothing matched."""
    if not (match or {}).get("id"):
        return fallback
    s = f"{match['title']} ({match['year']})" if match.get("year") else match["title"]
    return s + (f" S{match['season']:02d}" if match.get("season") is not None else "")
