"""qBittorrent: session cookie, logs in again when it expires. Only sees torrents with its tag."""

import urllib.error
import urllib.request
from http.cookiejar import CookieJar
from pathlib import Path
from typing import Any, ClassVar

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
        "Downloads through qBittorrent's Web UI. magpie only touches the torrents it added. They seed as long "
        "as qBittorrent's own share limits allow, except those from the indexers picked under Seed forever."
    )
    options = (
        Option(
            "url",
            "Web UI URL",
            "http://localhost:8090",
            "Found in qBittorrent → Settings → Web UI, for example http://myserver:8090.",
            env="QBIT_URL",
        ),
        Option("user", "Username", "", "The Web UI login.", env="QBIT_USER"),
        Option("password", "Password", "", env="QBIT_PASS", secret=True),
        Option(
            "downloads",
            "Downloads folder as qBittorrent sees it",
            "/downloads",
            "Its own name for the downloads folder. In a container that may be /downloads where magpie says "
            "/media/downloads, and magpie needs it to find the files. The suggestion is qBittorrent's default save "
            "path.",
            env="QBIT_DOWNLOADS",
            suggest=True,
        ),
        Option(
            "seed_forever",
            "Seed forever",
            [],
            "New torrents from these indexers ignore qBittorrent's ratio and seeding time limits. For trackers that "
            "want you to keep seeding. Torrents already in qBittorrent keep the limits they have.",
            suggest=True,
        ),
        Option(
            "tag",
            "Tag",
            "magpie",
            "magpie only follows torrents with this tag and leaves all others alone.",
            more=True,
        ),
    )

    # (url, user, password) qBittorrent turned down -> why. Shared by all instances and never tried again until Test:
    # after a few wrong logins qBittorrent bans magpie's address
    _refused: ClassVar[dict[tuple[str, str, str], str]] = {}

    def __init__(self, config: dict | None = None) -> None:
        super().__init__(config)
        self._opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))

    def _login(self) -> tuple[str, str, str]:
        return self.opt("url"), self.opt("user"), self.opt("password")

    def problem(self) -> str:
        return self._refused.get(self._login(), "")

    def _api(self, path: str, data: dict | None = None) -> Any:
        if known := self.problem():
            raise RuntimeError(known)
        url, user, password = login = self._login()
        for attempt in (1, 2):
            try:
                return request(f"{url}/api/v2/{path}", data, headers={"Referer": url}, opener=self._opener)
            except urllib.error.HTTPError as e:
                if e.code != 403 or attempt == 2:
                    raise
                try:  # qBittorrent 4 answers "Ok." / "Fails.", 5 answers 204 on success
                    ok = request(
                        f"{url}/api/v2/auth/login",
                        {"username": user, "password": password},
                        headers={"Referer": url},
                        opener=self._opener,
                        raw=True,
                    )
                except urllib.error.HTTPError as refused:
                    if refused.code not in (401, 403):  # a proxy's 502, say: worth trying again
                        raise
                    ok = "Banned" if refused.code == 403 else "Fails."
                if ok.strip() not in ("Ok.", ""):
                    self._refused[login] = (
                        "qBittorrent blocked magpie after too many wrong logins: check the username and password, "
                        "restart qBittorrent, then press Test"
                        if ok == "Banned"
                        else "qBittorrent refused the login: check the username and password"
                    )
                    raise RuntimeError(self._refused[login]) from e

    def add(self, url: str, job_id: int, indexer: str | None = None) -> None:
        data = {"urls": plugins.url_for_client(url), "tags": f"{self.opt('tag')},g{job_id}"}
        if (indexer or "").lower() in [name.lower() for name in self.opt("seed_forever")]:
            # -1: no limit
            data |= dict.fromkeys(("ratioLimit", "seedingTimeLimit", "inactiveSeedingTimeLimit"), -1)
        if self._api("torrents/add", data) == "Fails.":
            raise RuntimeError("qBittorrent rejected the torrent (already added?)")

    def torrents(self) -> list[Torrent]:
        return [torrent(t) for t in self._api(f"torrents/info?tag={self.opt('tag')}")]

    def untracked(self) -> list[Torrent]:
        return [t for t in map(torrent, self._api("torrents/info")) if t.job is None]

    def adopt(self, torrent_hash: str, job_id: int) -> None:
        self._api("torrents/addTags", {"hashes": torrent_hash, "tags": f"{self.opt('tag')},g{job_id}"})

    def files(self, torrent_hash: str) -> list[dict]:
        return self._api(f"torrents/files?hash={torrent_hash}")

    def delete(self, torrent_hash: str) -> None:
        self._api("torrents/delete", {"hashes": torrent_hash, "deleteFiles": "true"})

    def test(self) -> str:
        self._refused.pop(self._login(), None)  # asked for by hand: one more try
        version = self._api("app/version")
        return f"qBittorrent {version}: {len(self.torrents())} torrents of magpie"

    def suggestions(self, key: str) -> list[str]:
        if key == "seed_forever":
            from magpie.plugins.search import indexers  # it imports the plugins

            return sorted({ix["name"] for ix in indexers() if not ix.get("error")})
        return [str(self._api("app/defaultSavePath")).rstrip("/")] if key == "downloads" else []

    def local_dir(self, save_path: str) -> Path:
        root = self.opt("downloads")
        return Path(save_path).relative_to(root) if save_path.startswith(root) else Path()


def torrent(t: dict) -> Torrent:
    return Torrent(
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
        name=t["name"],
        size=t.get("size"),
    )


def job_id(tags: str) -> int | None:
    """The job a torrent belongs to, from its "g<id>" tag (qBittorrent joins tags with ", ")."""
    for tag in tags.split(","):
        tag = tag.strip()
        if tag.startswith("g") and tag[1:].isdigit():
            return int(tag[1:])
    return None
