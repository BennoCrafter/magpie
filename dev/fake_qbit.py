"""Fake qBittorrent for local testing: the few Web API calls magpie makes, no auth, nothing really downloads.

A torrent reads its file list from the real .torrent (or the magnet's name), "finds peers" for 3 s, then completes
file by file over 30 s, writing tiny stand-in files into FAKE_DOWNLOADS so linking runs for real. 40 s after it
finishes it reports stoppedUP, like a reached share limit, so cleanup runs too.
"""

import hashlib
import json
import os
import re
import shutil
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

DOWNLOADS = Path(os.environ.get("FAKE_DOWNLOADS", "dev/media/downloads"))
SAVE_PATH = "/downloads/"  # what magpie maps back to DOWNLOADS via QBIT_DOWNLOADS
FIND_PEERS, DOWNLOAD, SEED = 3, 30, 40
torrents = {}


def bdecode(b, i=0):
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


def from_magnet(url):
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


def metadata(url):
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


def progress(t):
    """State and per-file progress at this moment; writes each file once it completes."""
    age = time.time() - t["added"]
    total = sum(f["size"] for f in t["files"]) or 1
    if age < FIND_PEERS:
        return "metaDL", 0
    done = min((age - FIND_PEERS) / DOWNLOAD, 1)
    budget = done * total
    for f in t["files"]:  # files complete one after another, like a sequential download
        f["progress"] = max(0, min(budget / f["size"], 1)) if f["size"] else 1
        budget -= f["size"]
        path = DOWNLOADS / f["name"]
        if f["progress"] >= 1 and not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(f"fake download of {f['name']}\n")
    if done < 1:
        return "downloading", done
    return ("stoppedUP" if age > FIND_PEERS + DOWNLOAD + SEED else "uploading"), 1


def info(t):
    state, done = progress(t)
    total = sum(f["size"] for f in t["files"])
    downloading = state == "downloading"
    return {
        "hash": t["hash"],
        "name": t["name"],
        "tags": ", ".join(t["tags"]),
        "state": state,
        "progress": done,
        "dlspeed": int(total / DOWNLOAD) if downloading else 0,
        "total_size": total,
        "save_path": SAVE_PATH,
        "eta": int((1 - done) * DOWNLOAD) if downloading else 8640000,
    }


class Handler(BaseHTTPRequestHandler):
    def send(self, body, status=200):
        data = (body if isinstance(body, str) else json.dumps(body)).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path == "/api/v2/torrents/info":
            return self.send(
                [info(t) for t in torrents.values() if not q.get("tag") or q["tag"] in t["tags"]]
            )
        if url.path == "/api/v2/torrents/files":
            t = torrents.get(q.get("hash"))
            if not t or progress(t)[0] == "metaDL":
                return self.send([])
            return self.send(
                [{"name": f["name"], "size": f["size"], "progress": f.get("progress", 0)} for f in t["files"]]
            )
        self.send("not found", 404)

    def do_POST(self):
        form = {
            k: v[0]
            for k, v in parse_qs(
                self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
            ).items()
        }
        path = urlparse(self.path).path
        if path == "/api/v2/auth/login":
            return self.send("Ok.")
        if path == "/api/v2/torrents/add":
            try:
                h, name, files = metadata(form["urls"])
            except Exception as e:
                print("add failed:", e)
                return self.send("Fails.")
            if h in torrents:
                return self.send("Fails.")
            torrents[h] = {
                "hash": h,
                "name": name,
                "files": files,
                "added": time.time(),
                "tags": [t.strip() for t in form.get("tags", "").split(",") if t.strip()],
            }
            print(f"added {name} ({len(files)} files)")
            return self.send("Ok.")
        if path == "/api/v2/torrents/delete":
            for h in form.get("hashes", "").split("|"):
                t = torrents.pop(h, None)
                if t and form.get("deleteFiles") == "true":
                    top = DOWNLOADS / t["files"][0]["name"].split("/")[0]
                    shutil.rmtree(top) if top.is_dir() else top.unlink(missing_ok=True)
            return self.send("")
        self.send("not found", 404)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    port = int(os.environ.get("FAKE_QBIT_PORT", 8091))
    print(f"fake qBittorrent on http://localhost:{port}, files in {DOWNLOADS}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
