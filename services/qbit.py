"""qBittorrent: session cookie, logs in again when it expires. Only sees torrents tagged "magpie"."""

import os
import urllib.error
import urllib.request
from http.cookiejar import CookieJar
from typing import Any

from services import prowlarr
from services.http import request

URL, USER, PASS = (
    os.environ.get("QBIT_URL", "http://localhost:8090"),
    os.environ.get("QBIT_USER", ""),
    os.environ.get("QBIT_PASS", ""),
)
TAG = "magpie"
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))


def _api(path: str, data: dict | None = None) -> Any:
    for attempt in (1, 2):
        try:
            return request(f"{URL}/api/v2/{path}", data, headers={"Referer": URL}, opener=_opener)
        except urllib.error.HTTPError as e:
            if e.code != 403 or attempt == 2:
                raise
            try:  # qBittorrent 4 answers "Ok." / "Fails.", 5 answers 204 on success
                ok = request(
                    f"{URL}/api/v2/auth/login",
                    {"username": USER, "password": PASS},
                    headers={"Referer": URL},
                    opener=_opener,
                    raw=True,
                )
            except urllib.error.HTTPError:
                ok = "Fails."
            if ok.strip() not in ("Ok.", ""):
                raise RuntimeError("qBittorrent login failed: check QBIT_USER / QBIT_PASS") from e


def add(url: str, job_id: int) -> None:
    if (
        _api("torrents/add", {"urls": prowlarr.url_for_qbit(url), "tags": f"{TAG},{job_tag(job_id)}"})
        == "Fails."
    ):
        raise RuntimeError("qBittorrent rejected the torrent (already added?)")


def torrents() -> list[dict]:
    return _api(f"torrents/info?tag={TAG}")


def files(torrent_hash: str) -> list[dict]:
    return _api(f"torrents/files?hash={torrent_hash}")


def delete(torrent_hash: str) -> None:
    _api("torrents/delete", {"hashes": torrent_hash, "deleteFiles": "true"})


def job_tag(job_id: int) -> str:
    return f"g{job_id}"


def job_id(torrent: dict) -> int | None:
    """The job a torrent belongs to, from its "g<id>" tag (qBittorrent joins tags with ", ")."""
    for tag in torrent["tags"].split(","):
        tag = tag.strip()
        if tag.startswith("g") and tag[1:].isdigit():
            return int(tag[1:])
    return None
