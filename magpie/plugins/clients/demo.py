"""Demo: a download client that downloads nothing. It reads the file list from the real .torrent (or the magnet's
name), "finds peers", then completes file by file while writing tiny stand-in files into the downloads folder, and
stops seeding a while later, so linking and cleanup run for real. For trying magpie, dev/dev.sh and the e2e test;
torrents live in memory and are gone after a restart."""

import hashlib
import re
import shutil
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from magpie.models import Torrent
from magpie.plugins.clients.base import DownloadClient
from magpie.plugins.core import Option, register
from magpie.plugins.services.library import lib


@register
class Demo(DownloadClient):
    name = "demo"
    label = "Demo (nothing is really downloaded)"
    description = "Pretends to download by writing tiny stand-in files, so you can try magpie without a torrent client."
    connection = False
    options = (
        Option(
            "find_peers", "Finding peers (s)", 3.0, "How long a new torrent waits before it starts.", min=0, more=True
        ),
        Option(
            "download",
            "Downloading (s)",
            30.0,
            "How long the whole torrent takes. Files finish one after another.",
            min=0,
            more=True,
        ),
        Option(
            "seed",
            "Seeding until stopped (s)",
            40.0,
            "Then the torrent counts as done seeding, and magpie cleans it up.",
            min=0,
            more=True,
        ),
    )

    def __init__(self, config: dict | None = None) -> None:
        super().__init__(config)
        self._torrents: dict[str, dict] = {}
        self._lock = threading.Lock()

    def add(self, url: str, job_id: int, indexer: str | None = None) -> None:
        h, name, files = metadata(url)
        with self._lock:
            if h in self._torrents:
                raise RuntimeError("already added")
            self._torrents[h] = {"hash": h, "name": name, "files": files, "added": time.time(), "job": job_id}

    def _progress(self, t: dict) -> tuple[str, float]:
        """State and per-file progress at this moment; writes each file once it completes."""
        peers, download, seed = self.opt("find_peers"), self.opt("download"), self.opt("seed")
        age = time.time() - t["added"]
        if age < peers:
            return "metadata", 0
        total = sum(f["size"] for f in t["files"]) or 1
        done = min((age - peers) / download, 1) if download else 1
        budget = done * total
        for f in t["files"]:  # files complete one after another, like a sequential download
            f["progress"] = max(0, min(budget / f["size"], 1)) if f["size"] else 1
            budget -= f["size"]
            path = Path(lib("downloads")) / f["name"]
            if f["progress"] >= 1 and not path.exists():
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(f"demo download of {f['name']}\n")
        if done < 1:
            return "downloading", done
        return ("stopped" if age > peers + download + seed else "done"), 1

    def torrents(self) -> list[Torrent]:
        out = []
        with self._lock:
            for t in self._torrents.values():
                state, done = self._progress(t)
                total = sum(f["size"] for f in t["files"])
                speed = (
                    int(total / self.opt("download"))
                    if state == "downloading" and self.opt("download")
                    else 0
                )
                eta = int((1 - done) * self.opt("download")) if state == "downloading" else None
                out.append(
                    Torrent(
                        t["hash"], t["job"], state, done, speed, eta, "", state, t["name"], total
                    )
                )
        return out

    def untracked(self) -> list[Torrent]:
        return [t for t in self.torrents() if t.job is None]

    def adopt(self, torrent_hash: str, job_id: int) -> None:
        with self._lock:
            self._torrents[torrent_hash]["job"] = job_id

    def files(self, torrent_hash: str) -> list[dict]:
        with self._lock:
            t = self._torrents.get(torrent_hash)
            if not t or self._progress(t)[0] == "metadata":
                return []
            return [
                {"name": f["name"], "size": f["size"], "progress": f.get("progress", 0)} for f in t["files"]
            ]

    def delete(self, torrent_hash: str) -> None:
        with self._lock:
            t = self._torrents.pop(torrent_hash, None)
        if t:
            top = Path(lib("downloads")) / t["files"][0]["name"].split("/")[0]
            shutil.rmtree(top) if top.is_dir() else top.unlink(missing_ok=True)

    def test(self) -> str:
        return f"Demo client: {len(self.torrents())} pretend torrents"

    def local_dir(self, save_path: str) -> Path:
        return Path()


def bdecode(b: bytes, i: int = 0) -> tuple:
    """Minimal bencode reader for .torrent files: returns (value, next index); strings stay bytes."""
    c = b[i : i + 1]
    if c == b"i":
        end = b.index(b"e", i)
        return int(b[i + 1 : end]), end + 1
    if c in (b"l", b"d"):
        items, i = [], i + 1
        while b[i : i + 1] != b"e":
            v, i = bdecode(b, i)
            items.append(v)
        return (dict(zip(items[::2], items[1::2], strict=True)) if c == b"d" else items), i + 1
    colon = b.index(b":", i)
    n = int(b[i:colon])
    return b[colon + 1 : colon + 1 + n], colon + 1 + n


def from_magnet(url: str) -> tuple[str, str, list[dict]]:
    q = parse_qs(urlparse(url).query)
    name = q.get("dn", ["Unknown.Release.1080p"])[0]
    btih = q.get("xt", [""])[0].rsplit(":", 1)[-1].lower() or hashlib.sha1(url.encode()).hexdigest()
    size = int(q.get("xl", [2 << 30])[0])
    # a magnet carries no file list: make a season pack ("Show.S01.720p") into 8 episodes, anything else one video
    m = re.search(r"\bS(\d{1,2})(?![\dE])", name, re.I)
    if not m:
        return btih, name, [{"name": name + ".mkv", "size": size}]
    stem = name[: m.start()].rstrip(" .")
    return (
        btih,
        name,
        [{"name": f"{name}/{stem}.S{int(m[1]):02d}E{e:02d}.mkv", "size": size // 8} for e in range(1, 9)],
    )


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # Prowlarr often redirects a download link to a magnet, which urllib can't follow


def metadata(url: str) -> tuple[str, str, list[dict]]:
    if url.startswith("magnet:"):
        return from_magnet(url)
    try:
        data = urllib.request.build_opener(NoRedirect).open(url, timeout=60).read()
    except urllib.error.HTTPError as e:
        if e.code in (301, 302, 303, 307, 308) and e.headers.get("Location", "").startswith("magnet:"):
            return from_magnet(e.headers["Location"])
        raise
    info = bdecode(data)[0][b"info"]
    name = info[b"name"].decode(errors="replace")
    files = [
        {"name": "/".join([name] + [p.decode(errors="replace") for p in f[b"path"]]), "size": f[b"length"]}
        for f in info.get(b"files", [])
    ] or [{"name": name, "size": info[b"length"]}]
    return hashlib.sha1(data).hexdigest(), name, files
