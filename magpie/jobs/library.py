"""The library on disk, as the media server shows it. Finished files are hardlinked in from the downloads folder, so they take no extra
space and stay when the download is deleted."""

import os
from pathlib import Path

from magpie import plugins
from magpie.models import Torrent
from magpie.naming.plan import roots
from magpie.plugins.services.library import lib


class Library:
    @property
    def root(self) -> Path:
        return Path(lib("library"))

    def source(self, t: Torrent, name: str) -> Path:
        """Where the client put a torrent file, as this container sees it."""
        return Path(lib("downloads")) / plugins.client().local_dir(t.save_path) / name

    def link(self, src: Path, rel: str) -> None:
        """Replaces what's at rel atomically, so an upgrade never leaves the episode missing (and keeps the media
        server's watch state)."""
        dest = self.root / rel
        if dest.exists() and dest.samefile(src):
            return  # already linked (an episode linked early); rename() would leave the tmp link behind
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(dest.name + ".magpie-tmp")
        tmp.unlink(missing_ok=True)
        os.link(src, tmp)
        tmp.replace(dest)

    def remove(self, rel: str) -> None:
        root = self.root
        (root / rel).unlink(missing_ok=True)
        keep = {root, *(root / r for r in roots())}
        for d in (root / rel).parents:  # drop folders that became empty, never the library roots
            if d in keep or not d.is_dir() or any(d.iterdir()):
                break
            d.rmdir()

    def refresh(self, paths: list[str], added: bool = True) -> None:
        try:
            plugins.mediaserver().updated(paths, added)
        except (
            Exception
        ) as e:  # files are in place either way; the media server's scheduled scan finds them later
            print("media server:", e)
