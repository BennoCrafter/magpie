from pathlib import Path

from magpie.models import Torrent
from magpie.plugins.core import Plugin


class DownloadClient(Plugin):
    """Downloads torrents for jobs. One is in use, chosen in Settings."""

    kind = "client"
    section = "downloads"
    connection = True

    def add(self, url: str, job_id: int, seed: dict | None = None) -> None:
        """seed: how long to seed it, {until: either | both | forever, ratio, days}, a limit that is None doesn't
        count; None: the client's own limits."""
        raise NotImplementedError

    def torrents(self) -> list[Torrent]:
        """Only the torrents with magpie's tag; job is None for one tagged by hand, not yet imported."""
        raise NotImplementedError

    def untracked(self) -> list[Torrent]:
        """Every torrent in the client that belongs to no job, for "Import from <client>"."""
        raise NotImplementedError

    def adopt(self, torrent_hash: str, job_id: int) -> None:
        """Tie a torrent magpie didn't add to a job, like add() does for its own."""
        raise NotImplementedError

    def seed_limits(self) -> dict | None:
        """The client's own limits, to show in Settings: {until, ratio, days, idle_days, removes: it deletes the torrent
        instead of stopping it, both: it can wait for both limits}. None when it has none to tell."""
        return None

    def files(self, torrent_hash: str) -> list[dict]:
        """[{"name": path inside the torrent, "size": bytes, "progress": 0..1}]"""
        raise NotImplementedError

    def delete(self, torrent_hash: str) -> None:
        """Remove the torrent and its downloaded files."""
        raise NotImplementedError

    def local_dir(self, save_path: str) -> Path:
        """A torrent's save path, relative to the downloads folder magpie sees."""
        raise NotImplementedError
