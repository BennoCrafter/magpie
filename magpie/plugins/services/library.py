"""Where files go and which files count, as settings: the library folders, what a real video is, and how sure a
TMDB match must be to link on its own."""

import os
import shutil
from pathlib import Path

from magpie import plugins
from magpie.plugins.core import Option, register
from magpie.plugins.services.base import Service


@register
class LibraryConfig(Service):
    name = "library"
    label = "Folders"
    description = "magpie hardlinks finished files from the downloads folder into the library. They take no extra space and stay when the download is deleted."
    section = "downloads"
    options = (
        Option(
            "downloads",
            "Downloads folder",
            "/media/downloads",
            "Where the download client's files are, as magpie sees them (/media/downloads in the default "
            "compose.yml). It has to be on the same disk as the library.",
            env="DOWNLOADS",
        ),
        Option(
            "library",
            "Library folder",
            "/media/library",
            "The media server's library as magpie sees it. The shows, movies and rule folders go in here.",
            env="LIBRARY",
        ),
    )

    def check(self, config: dict) -> None:
        downloads, library = Path(config["downloads"]), Path(config["library"])
        for label, path in (("Downloads folder", downloads), ("Library folder", library)):
            if not path.is_dir():
                raise ValueError(f"{label} {path} doesn't exist")
            if not os.access(path, os.W_OK):
                raise ValueError(f"{label} {path} isn't writable")
        if downloads.stat().st_dev != library.stat().st_dev:
            raise ValueError("Downloads and library are on different disks: hardlinks can't cross them")


def folders(downloads: str, library: str) -> dict:
    """What Settings → Folders shows under each path: {downloads: {found, writable, free}, library: .., same_disk}.
    same_disk is None until both folders are found."""
    out: dict = {}
    devices = []
    for key, raw in (("downloads", downloads), ("library", library)):
        path = Path(raw)
        found = bool(raw.strip()) and path.is_dir()  # Path("") is the current folder
        out[key] = {
            "found": found,
            "writable": found and os.access(path, os.W_OK),
            "free": shutil.disk_usage(path).free if found else None,
        }
        devices.append(path.stat().st_dev if found else None)
    out["same_disk"] = devices[0] == devices[1] if None not in devices else None
    return out


@register
class Layout(Service):
    name = "layout"
    label = "Library layout"
    description = "The folders and file names magpie uses in your library."
    section = "downloads"
    options = (
        Option("shows", "Shows folder", "shows", "Inside the library folder, like shows or TV/Series."),
        Option("movies", "Movies folder", "movies", "Inside the library folder, like movies."),
        Option(
            "episode_template",
            "Episode names",
            "{title} ({year}) [tmdbid-{tmdbid}]/Season {season:02}/{title} ({year}) {tag} - {name}",
            "Show folder / season folder / file name.",
        ),
        Option(
            "movie_template",
            "Movie names",
            "{title} ({year}) [tmdbid-{tmdbid}]/{title} ({year})",
            "Movie folder / file name.",
        ),
    )

    def check(self, config: dict) -> None:
        from magpie.naming.plan import examples  # naming imports this module

        for key, label in (("shows", "Shows folder"), ("movies", "Movies folder")):
            subfolder(config[key], label)
        examples(config)


def subfolder(path: str, label: str = "Folder") -> str:
    """A folder inside the library: "anime/" -> "anime"; nothing that leaves the library."""
    path = path.strip().strip("/")
    if not path or ".." in path.split("/") or path.startswith("~"):
        raise ValueError(f"{label} has to be a folder inside the library, like anime or TV/Anime")
    return path


@register
class VideoRules(Service):
    name = "video"
    label = "What counts as a video"
    description = "Which files of a torrent go into the library. Samples, trailers and extras stay out."
    section = "downloads"
    options = (
        Option(
            "min_video_mb",
            "Smallest real video (MB)",
            50,
            "Smaller videos are samples or trailers and are skipped.",
            min=0,
        ),
        Option(
            "video",
            "Video extensions",
            [".mkv", ".mp4", ".avi", ".m4v", ".mov", ".ts", ".wmv", ".webm"],
            more=True,
        ),
        Option(
            "subtitles",
            "Subtitle extensions",
            [".srt", ".ass", ".ssa", ".sub", ".idx", ".vtt"],
            "Subtitles go next to their episode and keep their language, like .deu.forced.srt.",
            more=True,
        ),
        Option(
            "extra_dirs",
            "Extras folders",
            ["sample", "samples", "extras", "featurettes", "behind the scenes", "deleted scenes", "trailers"],
            "Videos in folders with these names are skipped.",
            more=True,
        ),
    )


@register
class Confidence(Service):
    name = "confidence"
    label = "How sure a match must be"
    description = 'The score a match needs to count as sure. Each download gets 0 to 100 for how well its name fits the TMDB title. Under "When a download finishes" you choose whether only sure matches go into the library on their own.'
    section = "matching"
    options = (
        Option(
            "high",
            "Sure match from",
            85,
            "An exact title with the right year scores 98.",
            min=0,
            max=100,
        ),
        Option("medium", "Likely match from", 60, "Anything lower counts as unsure.", min=0, max=100),
    )


def lib(key: str):
    """A setting of the library folders and layout, what counts as a video, or the confidence levels."""
    for name in ("library", "layout", "video", "confidence"):
        cls = plugins.registry()["service"][name]
        if any(o.key == key for o in cls.options):
            return plugins.get("service", name).opt(key)
    raise KeyError(key)


def video_exts() -> set[str]:
    return {e.lower() for e in lib("video")}


def sub_exts() -> set[str]:
    return {e.lower() for e in lib("subtitles")}
