"""HTTP API and static files. Routes are tables of path -> handler; handlers get the query (GET) or JSON body (POST)."""

import base64
import json
import os
import re
import threading
import time
from collections.abc import Callable, Hashable
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import jobs
import naming
import store
from services import prowlarr

STATIC = Path(__file__).parent / "web" / "dist"  # built by `pnpm build` in web/
CACHE_SECONDS = 600
VERSION = os.environ.get("MAGPIE_VERSION", "dev")  # the release tag, set by the image build
_cache, _cache_lock = {}, threading.Lock()


def cached(key: Hashable, fn: Callable[[], Any]) -> Any:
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


def search(query: dict[str, str]) -> list[dict]:
    text, indexer = query.get("q", "").strip(), int(query.get("indexer", 0))
    if not text:
        raise ValueError("empty search")
    return cached(
        ("search", text.lower(), indexer),
        lambda: [{**r, **naming.release_info(r["title"])} for r in prowlarr.search(text, indexer)],
    )


def suggest(query: dict[str, str]) -> dict:
    text = query.get("q", "").strip()
    return cached(("suggest", text.lower()), lambda: naming.clean_query(text))


def add_job(body: dict) -> dict:
    return {"id": jobs.add(body.get("title", ""), body.get("url"), body.get("size"), body.get("indexer"))}


def test_webhook(body: dict) -> dict:
    jobs.test_webhook(body.get("url"))
    return {}


GET = {
    "/api/jobs": lambda q: store.jobs(),
    "/api/version": lambda q: {"version": VERSION},
    "/api/settings": lambda q: store.public_settings(),
    "/api/indexers": lambda q: cached("indexers", prowlarr.indexers),
    "/api/suggest": suggest,
    "/api/search": search,
}
POST = {
    "/api/jobs": add_job,
    "/api/settings": store.save_settings,
    "/api/settings/test-webhook": test_webhook,
}
JOB_ACTIONS = {
    "confirm": lambda job_id, body: jobs.confirm(job_id),
    "cancel": lambda job_id, body: jobs.cancel(job_id),
    "remove": lambda job_id, body: jobs.remove(job_id),
    "unlink": lambda job_id, body: jobs.unlink(job_id),
    "match": jobs.rematch,
}


COOKIE = "magpie_session"
PUBLIC = {"/api/login", "/api/logout", "/api/version"}  # reachable before logging in, like the page itself


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC, **kwargs)

    def authorized(self) -> bool:
        """The page and its assets are public (it shows the login form); the API needs the session cookie."""
        path = urlparse(self.path).path
        if not path.startswith("/api/") or path in PUBLIC or not store.auth_enabled():
            return True
        cookie = SimpleCookie(self.headers.get("Cookie", "")).get(COOKIE)
        if cookie and store.check_session(cookie.value):
            return True
        auth = self.headers.get("Authorization", "")  # scripts may still send HTTP Basic auth
        if auth.startswith("Basic "):
            try:
                user, _, password = base64.b64decode(auth[6:]).decode().partition(":")
            except ValueError:
                user, password = "", ""
            if store.check_login(user, password):
                return True
        # no WWW-Authenticate header: that would make the browser show its own login prompt
        self.send_json(401, {"error": "login required"})
        return False

    def login(self, body: dict) -> None:
        if not store.check_login(str(body.get("username", "")), str(body.get("password", ""))):
            time.sleep(1)  # slows down password guessing
            return self.send_json(401, {"error": "Wrong username or password"})
        cookie = f"{COOKIE}={store.session_token()}; Max-Age={store.SESSION_DAYS * 86400}; Path=/; HttpOnly; SameSite=Lax"
        self.send_json(200, {}, cookie)

    def logout(self) -> None:
        self.send_json(200, {}, f"{COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax")

    def do_GET(self):
        if not self.authorized():
            return
        url = urlparse(self.path)
        route = GET.get(url.path)
        if not route:
            return super().do_GET()
        self.respond(lambda: route({k: v[0] for k, v in parse_qs(url.query).items()}))

    def do_POST(self):
        if not self.authorized():
            return
        path = urlparse(self.path).path
        route = POST.get(path)
        if not route and (m := re.fullmatch(r"/api/jobs/(\d+)/(\w+)", path)) and m[2] in JOB_ACTIONS:
            route = lambda body: JOB_ACTIONS[m[2]](int(m[1]), body) or {}  # noqa: E731
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or "{}")
        if path == "/api/login":
            return self.login(body)
        if path == "/api/logout":
            return self.logout()
        if not route:
            return self.send_json(404, {"error": "not found"})
        self.respond(lambda: route(body))

    def respond(self, handler: Callable[[], Any]) -> None:
        """Bad input -> 400, a failing backend (Prowlarr, qBittorrent, TMDB...) -> 502."""
        try:
            self.send_json(200, handler())
        except ValueError as e:
            self.send_json(400, {"error": str(e)})
        except Exception as e:
            self.send_json(502, {"error": str(e)})

    def send_json(self, status: int, body: Any, cookie: str | None = None) -> None:
        data = json.dumps(body).encode()
        self.send_response(status)
        if cookie:
            self.send_header("Set-Cookie", cookie)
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
