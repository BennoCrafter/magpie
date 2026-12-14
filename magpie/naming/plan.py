"""Torrent files -> library paths, in Jellyfin's naming."""

import re
from pathlib import Path

from babelfish import Language, LanguageReverseError
from guessit import guessit

from magpie.naming.text import episodes, first, norm, safe
from magpie.plugins.services.library import lib, sub_exts, video_exts

RANK = {"low": 0, "medium": 1, "high": 2}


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
    if path.suffix.lower() not in sub_exts():
        return ""
    if tail := re.search(r"((?:\.[a-z]{2,3})?(?:\.forced|\.sdh)?)$", path.stem, re.I)[1].lower():
        return tail
    # RARBG-style "Subs/<episode>/2_English.srt": the language spelled out as the last word
    try:
        return "." + Language.fromname(re.split(r"[\W_]+", path.stem)[-1].title()).alpha3
    except LanguageReverseError:
        return ""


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
    video, subs = video_exts(), sub_exts()
    min_video, extra_dirs = lib("min_video_mb") << 20, {d.lower() for d in lib("extra_dirs")}
    videos = [f for f in files if Path(f["name"]).suffix.lower() in video]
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
        if ext not in video | subs:
            row["skip"] = "not a video"
            continue
        if ext in video and (
            f["size"] < min_video
            or extra_dirs & {p.lower() for p in path.parts[:-1]}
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
            if ext in video and f is not biggest:
                row["skip"] = "extra (not the main video)"
                continue
            dest = f"movies/{folder}/{base}{lang}{ext}"
        if ext in subs:
            # a second subtitle in the same language (often SDH) gets a number instead of blocking the job
            stem, n = dest.removesuffix(ext), 2
            while dest in used:
                dest, n = f"{stem}.{n}{ext}", n + 1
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
