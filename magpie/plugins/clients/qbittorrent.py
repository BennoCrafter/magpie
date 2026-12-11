"""qBittorrent: session cookie, logs in again when it expires. Only sees torrents with its tag."""

import urllib.error
import urllib.request
from http.cookiejar import CookieJar
from pathlib import Path
from typing import Any

from magpie import plugins
from magpie.models import Torrent
from magpie.net import request
from magpie.plugins.clients.base import DownloadClient
from magpie.plugins.core import Option, register

DONE = {"uploading", "stalledUP", "queuedUP", "forcedUP", "checkingUP"}
STOPPED = {"pausedUP", "stoppedUP"}  # qBittorrent's share limit (ratio / seeding time) stops the torrent
STATES = {"metaDL": "metadata", "stalledDL": "stalled", "error": "error", "missingFiles": "error"}


@register
class QBittorrent(DownloadClient):
    name = "qbittorrent"
    label = "qBittorrent"
    description = (
        "Downloads with your qBittorrent through its Web UI. magpie only touches torrents it added (they carry its "
        "tag) and never changes their seeding limits: they seed as long as qBittorrent's own share limits say."
    )
    options = (
        Option(
            "url",
            "Web UI URL",
            "http://localhost:8090",
            "qBittorrent → Settings → Web UI, e.g. http://myserver:8090.",
            env="QBIT_URL",
        ),
        Option("user", "Username", "", "The Web UI login.", env="QBIT_USER"),
        Option("password", "Password", "", env="QBIT_PASS", secret=True),
        Option(
            "downloads",
            "Downloads folder as qBittorrent sees it",
            "/downloads",
            "qBittorrent reports where it saved a torrent by its own path. When it runs in a container, that path "
            "differs from magpie's: e.g. qBittorrent says /downloads, and the same folder is /media/downloads for "
            "magpie (Downloads → Folders). Put qBittorrent's path here, so magpie finds the files. "
            "The suggestion is qBittorrent's own default save path.",
            env="QBIT_DOWNLOADS",
            suggest=True,
        ),
        Option(
            "tag",
            "Tag",
            "magpie",
            "magpie only follows torrents with this tag; others in qBittorrent stay untouched.",
            more=True,
        ),
    )

    def __init__(self, config: dict | None = None) -> None:
        super().__init__(config)
        self._opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))

    def _api(self, path: str, data: dict | None = None) -> Any:
        url = self.opt("url")
        for attempt in (1, 2):
            try:
                return request(f"{url}/api/v2/{path}", data, headers={"Referer": url}, opener=self._opener)
            except urllib.error.HTTPError as e:
                if e.code != 403 or attempt == 2:
                    raise
                try:  # qBittorrent 4 answers "Ok." / "Fails.", 5 answers 204 on success
                    ok = request(
                        f"{url}/api/v2/auth/login",
                        {"username": self.opt("user"), "password": self.opt("password")},
                        headers={"Referer": url},
                        opener=self._opener,
                        raw=True,
                    )
                except urllib.error.HTTPError:
                    ok = "Fails."
                if ok.strip() not in ("Ok.", ""):
                    raise RuntimeError("qBittorrent login failed: check the username and password") from e

    def add(self, url: str, job_id: int) -> None:
        tags = f"{self.opt('tag')},g{job_id}"
        if self._api("torrents/add", {"urls": plugins.url_for_client(url), "tags": tags}) == "Fails.":
            raise RuntimeError("qBittorrent rejected the torrent (already added?)")

    def torrents(self) -> list[Torrent]:
        return [
            Torrent(
                hash=t["hash"],
                job=job_id(t["tags"]),
                state="done"
                if t["state"] in DONE
                else "stopped"
                if t["state"] in STOPPED
                else STATES.get(t["state"], "downloading"),
                progress=t["progress"],
                speed=t["dlspeed"],
                eta=t["eta"],
                save_path=t["save_path"],
                label=t["state"],
            )
            for t in self._api(f"torrents/info?tag={self.opt('tag')}")
        ]

    def files(self, torrent_hash: str) -> list[dict]:
        return self._api(f"torrents/files?hash={torrent_hash}")

    def delete(self, torrent_hash: str) -> None:
        self._api("torrents/delete", {"hashes": torrent_hash, "deleteFiles": "true"})

    def test(self) -> str:
        version = self._api("app/version")
        return f"qBittorrent {version}: {len(self.torrents())} torrents of magpie"

    def suggestions(self, key: str) -> list[str]:
        return [str(self._api("app/defaultSavePath")).rstrip("/")] if key == "downloads" else []

    def local_dir(self, save_path: str) -> Path:
        root = self.opt("downloads")
        return Path(save_path).relative_to(root) if save_path.startswith(root) else Path()


def job_id(tags: str) -> int | None:
    """The job a torrent belongs to, from its "g<id>" tag (qBittorrent joins tags with ", ")."""
    for tag in tags.split(","):
        tag = tag.strip()
        if tag.startswith("g") and tag[1:].isdigit():
            return int(tag[1:])
    return None
