import base64
import json
import os
import re
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import clients
import identify
import jobs

STATIC = Path(__file__).parent / "static"
CACHE_SECONDS = 600
_cache, _cache_lock = {}, threading.Lock()


def cached(key, fn):
    """Prowlarr asks every indexer live and caches nothing; repeat searches within 10 minutes come from here."""
    with _cache_lock:
        hit = _cache.get(key)
        if hit and hit[0] > time.time():
            return hit[1]
    value = fn()
    if value == []:
        return value  # an empty answer is often a hiccup (indexer down, VPN DNS); ask again next time
    with _cache_lock:
        _cache[key] = (time.time() + CACHE_SECONDS, value)
        for k in [k for k, v in _cache.items() if v[0] < time.time()]:
            del _cache[k]
    return value


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC, **kwargs)

    def authorized(self):
        auth = self.headers.get("Authorization", "")
        user, _, password = "", "", ""
        if auth.startswith("Basic "):
            try:
                user, _, password = base64.b64decode(auth[6:]).decode().partition(":")
            except ValueError:
                pass
        if jobs.check_login(user, password):
            return True
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="grabbr"')
        self.send_header("Content-Length", "0")
        self.end_headers()
        return False

    def do_GET(self):
        if not self.authorized():
            return
        url = urlparse(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if url.path == "/api/jobs":
                return self.send_json(200, jobs.q("SELECT * FROM jobs ORDER BY id DESC"))
            if url.path == "/api/settings":
                return self.send_json(200, jobs.public_settings())
            if url.path == "/api/indexers":
                return self.send_json(200, cached("indexers", clients.indexers))
            if url.path == "/api/suggest":
                text = query.get("q", "").strip()
                return self.send_json(200, cached(("suggest", text.lower()), lambda: identify.clean_query(text)))
            if url.path == "/api/search":
                text, indexer = query.get("q", "").strip(), int(query.get("indexer", 0))
                if not text:
                    return self.send_json(400, {"error": "empty search"})
                return self.send_json(200, cached(("search", text.lower(), indexer), lambda: [
                    {**r, **identify.release_info(r["title"])} for r in clients.search(text, indexer)]))
        except Exception as e:
            return self.send_json(502, {"error": str(e)})
        return super().do_GET()

    def do_POST(self):
        if not self.authorized():
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "{}")
            path = urlparse(self.path).path
            if path == "/api/jobs":
                jid = jobs.add(body.get("title", ""), body.get("url"), body.get("size"), body.get("indexer"))
                return self.send_json(200, {"id": jid})
            if path == "/api/settings":
                return self.send_json(200, jobs.save_settings(body))
            if path == "/api/settings/test-webhook":
                jobs.test_webhook(body.get("url"))
                return self.send_json(200, {})
            m = re.fullmatch(r"/api/jobs/(\d+)/(confirm|cancel|remove|unlink|match)", path)
            if m:
                if m[2] == "match":
                    jobs.rematch(int(m[1]), body)
                else:
                    getattr(jobs, m[2])(int(m[1]))
                return self.send_json(200, {})
            self.send_json(404, {"error": "not found"})
        except ValueError as e:
            self.send_json(400, {"error": str(e)})
        except Exception as e:
            self.send_json(502, {"error": str(e)})

    def send_json(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    missing = [k for k in ("TMDB_KEY", "PROWLARR_KEY", "QBIT_USER", "QBIT_PASS") if not os.environ.get(k)]
    if missing:
        raise SystemExit("missing in .env: " + ", ".join(missing))
    if not os.environ.get("JELLYFIN_KEY"):
        print("JELLYFIN_KEY not set: Jellyfin picks up new files at its next scheduled scan")
    jobs.start()
    port = int(os.environ.get("PORT", 8000))
    print(f"http://localhost:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
