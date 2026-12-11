from pathlib import Path

from magpie.models import Torrent
from magpie.plugins.core import Plugin


class DownloadClient(Plugin):
    """Downloads torrents for jobs. One is in use, chosen in Settings."""

    kind = "client"
    section = "downloads"
    connection = True

    def add(self, url: str, job_id: int) -> None:
        raise NotImplementedError

    def torrents(self) -> list[Torrent]:
        """Only the torrents magpie added."""
        raise NotImplementedError

    def files(self, torrent_hash: str) -> list[dict]:
        """[{"name": path inside the torrent, "size": bytes, "progress": 0..1}]"""
        raise NotImplementedError

    def delete(self, torrent_hash: str) -> None:
        """Remove the torrent and its downloaded files."""
        raise NotImplementedError

    def local_dir(self, save_path: str) -> Path:
        """A torrent's save path, relative to the downloads folder magpie sees."""
        raise NotImplementedError
