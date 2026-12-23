"""Torrent files -> library paths, in Jellyfin's naming."""

import re
from pathlib import Path

from babelfish import Language, LanguageReverseError
from guessit import guessit

from magpie import app
from magpie.naming.text import episodes, first, norm, safe
from magpie.plugins.services import tmdb
from magpie.plugins.services.library import lib, sub_exts, subfolder, video_exts

RANK = {"low": 0, "medium": 1, "high": 2}


FIELDS = "{title}, {year}, {tmdbid}, {season}, {episode}, {tag}, {episode_name}"


def show_folder(root: Path, m: dict) -> str:
    """Existing folder for this title (by tmdb id or "Title (Year)"), else a new one from the template."""
    base = base_name(m)
    if root.is_dir():
        for d in sorted(root.iterdir()):
            plain = norm(re.sub(r"\[[^\]]*\]", "", d.name))
            if d.is_dir() and (f"[tmdbid-{m['id']}]" in d.name or plain in (norm(base), norm(m["title"]))):
                return d.name
    return render(template(m)[0], m)


def template(m: dict, config: dict | None = None) -> tuple[str, str]:
    """(folder, path in it) of the title's naming template."""
    key = "episode_template" if m["kind"] == "tv" else "movie_template"
    head, _, rest = (config[key] if config else lib(key)).partition("/")
    return head, rest


def render(
    text: str, m: dict, season: int | None = None, eps: list[int] | None = None, name: str = ""
) -> str:
    """A template filled in: "{title} ({year})" -> "Dune (2021)". Parts left empty go: "Dune ()" -> "Dune",
    "Dark S01E02 - " -> "Dark S01E02"."""
    out = text.format(
        title=safe(m["title"] or ""),
        year=m.get("year") or "",
        tmdbid=m.get("id") or "",
        season=season or 0,
        episode=(eps or [0])[0],
        tag=episode_tag(season or 0, eps) if eps else "",
        episode_name=safe(name),
    )
    out = re.sub(r"\s*(\(\)|\[\]|\[tmdbid-\])", "", out)
    parts = (re.sub(r"( -)+(?= -|$)", "", " ".join(p.split())) for p in out.split("/"))
    return "/".join(p.strip(" .") for p in parts)


def examples(config: dict) -> dict:
    """What the layout settings make of a show and a movie; raises with what's wrong in a template."""
    show = {"kind": "tv", "id": 259909, "title": "Dexter: Resurrection", "year": 2025}
    movie = {"kind": "movie", "id": 438631, "title": "Dune", "year": 2021}
    out = {}
    for key, m, root, season, eps in (
        ("episode", show, config["shows"], 2, [5]),
        ("movie", movie, config["movies"], None, None),
    ):
        label = "Episode names" if season else "Movie names"
        raw = template(m, config)
        if not raw[0].strip() or not raw[1].strip():
            raise ValueError(f"{label} needs a folder, a / and then the file name")
        try:
            name, rest = (render(t, m, season, eps, "Episode name") for t in raw)
        except (KeyError, IndexError, AttributeError):
            raise ValueError(f"{label}: unknown placeholder. You can use {FIELDS}") from None
        except ValueError as e:
            raise ValueError(f"{label}: {e}") from None
        if season and not re.search(r"\{(tag|episode)\b", raw[1]):
            raise ValueError(
                f"{label}: the file name needs {{tag}} or {{episode}}, or every episode gets the same name"
            )
        if any(p in ("", "..") for p in f"{name}/{rest}".split("/")):
            raise ValueError(f"{label}: a folder or file name comes out empty")
        out[key] = f"{root.strip('/')}/{name}/{rest}.mkv"
    return out


def roots() -> list[str]:
    """Every library folder magpie puts titles in: shows, movies, then the rules' folders."""
    found = [
        subfolder(lib("shows")),
        subfolder(lib("movies")),
        *(r["path"] for r in app.settings.get()["path_rules"]),
    ]
    return list(dict.fromkeys(found))


def pick_root(kind: str, categories: list[str] | None, indexer: str | None) -> str:
    """The folder of the first path rule that fits the release, else the shows or movies folder."""
    for r in app.settings.get()["path_rules"]:
        values = (categories or []) if r["field"] == "category" else [indexer or ""]
        if any(r["value"].lower() in v.lower() for v in values):
            return r["path"]
    return subfolder(lib("shows" if kind == "tv" else "movies"))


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


def file_dest(m: dict, root: str, folder: str, lang: str, ext: str, season=None, eps=None) -> str:
    text = template(m)[1]
    plain = f"{root}/{folder}/{render(text, m, season, eps)}{lang}{ext}"
    # an episode already there without its name keeps that file name, so a new download replaces it
    if not eps or "{episode_name" not in text or (Path(lib("library")) / plain).exists():
        return plain
    return f"{root}/{folder}/{render(text, m, season, eps, episode_name(m['id'], season, eps))}{lang}{ext}"


def episode_name(tv_id: int, season: int, eps: list[int]) -> str:
    """ "Pilot", or "Pilot + The Cat" for a double episode; cut, as a file name holds 255 bytes at most."""
    names = tmdb.episodes(tv_id, season)
    return " + ".join(names[e] for e in eps if names.get(e))[:100]


def plan(m: dict, files: list[dict], library: Path | str, root: str | None = None) -> list[dict]:
    """One row per torrent file: {name, size, dest (relative to library) or None, skip, confidence, reason}.
    root: the library folder it goes to; the shows or movies folder by default."""
    rows, used = [], set()
    tv = m["kind"] == "tv"
    root = root or subfolder(lib("shows" if tv else "movies"))
    folder = show_folder(Path(library) / root, m) if m.get("id") else None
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
            dest = file_dest(m, root, folder, lang, ext, season, eps)
        else:
            if ext in video and f is not biggest:
                row["skip"] = "extra (not the main video)"
                continue
            dest = file_dest(m, root, folder, lang, ext)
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
