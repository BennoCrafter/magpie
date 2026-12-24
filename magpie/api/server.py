"""The HTTP server: static files, login, JSON routes (routes.py) and the search event stream."""

import base64
import json
import re
import threading
import time
from collections.abc import Callable
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from magpie import app
from magpie.api.routes import GET, JOB_ACTIONS, POST, open_in_library
from magpie.plugins import search
from magpie.store.sessions import DAYS

STATIC = Path(__file__).parents[2] / "web" / "dist"  # built by `pnpm build` in web/
COOKIE = "magpie_session"
PUBLIC = {"/api/login", "/api/logout", "/api/version"}  # reachable before logging in, like the page itself


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC, **kwargs)

    def authorized(self) -> bool:
        """The page and its assets are public (it shows the login form); the API needs the session cookie."""
        path = urlparse(self.path).path
        if not path.startswith("/api/") or path in PUBLIC or not app.settings.auth_enabled():
            return True
        cookie = SimpleCookie(self.headers.get("Cookie", "")).get(COOKIE)
        if cookie and app.sessions.check(cookie.value):
            return True
        auth = self.headers.get("Authorization", "")  # scripts may still send HTTP Basic auth
        if auth.startswith("Basic "):
            try:
                user, _, password = base64.b64decode(auth[6:]).decode().partition(":")
            except ValueError:
                user, password = "", ""
            if app.settings.check_login(user, password):
                return True
        # no WWW-Authenticate header: that would make the browser show its own login prompt
        self.send_json(401, {"error": "login required"})
        return False

    def login(self, body: dict) -> None:
        if not app.settings.check_login(str(body.get("username", "")), str(body.get("password", ""))):
            time.sleep(1)  # slows down password guessing
            return self.send_json(401, {"error": "Wrong username or password"})
        cookie = f"{COOKIE}={app.sessions.token()}; Max-Age={DAYS * 86400}; Path=/; HttpOnly; SameSite=Lax"
        self.send_json(200, {}, cookie)

    def logout(self) -> None:
        self.send_json(200, {}, f"{COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax")

    def do_GET(self):
        if not self.authorized():
            return
        url = urlparse(self.path)
        if url.path == "/api/search":
            params = parse_qs(url.query)
            return self.stream_search(params.get("q", [""])[0], fresh="fresh" in params)
        if url.path == "/api/jobs/go":
            return self.go_to_library(parse_qs(url.query).get("id", ["0"])[0])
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

    def go_to_library(self, job_id: str) -> None:
        """Notification buttons land here: the lookup runs at click time, after the media server's scan."""
        try:
            target = open_in_library(int(job_id))["url"]
        except Exception as e:
            body = str(e).encode()
            self.send_response(404)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(302)
        self.send_header("Location", target)
        self.end_headers()

    def stream_search(self, text: str, fresh: bool = False) -> None:
        """Server-sent events, see search.run. A closed tab stops the events; the indexer requests still finish."""
        if not text.strip():
            return self.send_json(400, {"error": "empty search"})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        lock, gone = threading.Lock(), threading.Event()

        def emit(event: str, data: Any) -> None:
            if gone.is_set():
                return
            with lock:
                try:
                    self.wfile.write(f"event: {event}\ndata: {json.dumps(data)}\n\n".encode())
                    self.wfile.flush()
                except OSError:
                    gone.set()

        try:
            search.run(text, emit, fresh)
        except Exception as e:
            emit("fail", {"error": str(e)})
        self.close_connection = True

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
