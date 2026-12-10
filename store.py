"""Persistent state under data/: download jobs in SQLite, settings (with the login) in a JSON file."""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from pathlib import Path

from services.notify import DISCORD_PREFIXES

DATA = Path(os.environ.get("MAGPIE_DATA", Path(__file__).parent / "data"))
DATA.mkdir(parents=True, exist_ok=True)

# --- jobs ---

JSON_COLUMNS = ("match", "files", "linked", "notified")
_lock = threading.Lock()
_db = sqlite3.connect(DATA / "jobs.db", check_same_thread=False, isolation_level=None)
_db.row_factory = sqlite3.Row
_db.executescript("""
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, title TEXT, url TEXT, size INTEGER, indexer TEXT, hash TEXT,
  status TEXT,            -- downloading, review, linked, error, cancelled
  progress REAL DEFAULT 0, speed REAL, eta INTEGER, state TEXT,
  match TEXT, files TEXT, confidence TEXT, confirmed INTEGER DEFAULT 0,
  linked TEXT,            -- JSON list of library paths this job created
  error TEXT, notified TEXT DEFAULT '[]', stalled_since REAL, cleaned INTEGER DEFAULT 0, created REAL, finished REAL
);
""")


def _execute(sql: str, args: tuple) -> tuple[int | None, list[dict]]:
    with _lock:
        cur = _db.execute(sql, args)
        return cur.lastrowid, [dict(r) for r in cur]


def jobs(where: str = "1", *args: object) -> list[dict]:
    rows = _execute(f"SELECT * FROM jobs WHERE {where} ORDER BY id DESC", args)[1]
    for r in rows:
        for c in JSON_COLUMNS:
            r[c] = json.loads(r[c]) if r[c] else None
    return rows


def job(job_id: int) -> dict:
    rows = jobs("id=?", job_id)
    if not rows:
        raise ValueError("no such job")
    return rows[0]


def add_job(**cols: object) -> int:
    return _execute(
        f"INSERT INTO jobs ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})", tuple(cols.values())
    )[0]


def update_job(job_id: int, **cols: object) -> None:
    values = [json.dumps(v) if k in JSON_COLUMNS and v is not None else v for k, v in cols.items()]
    _execute(f"UPDATE jobs SET {', '.join(f'{k}=?' for k in cols)} WHERE id=?", (*values, job_id))


def delete_job(job_id: int, statuses: tuple[str, ...]) -> None:
    _execute(
        f"DELETE FROM jobs WHERE id=? AND status IN ({', '.join('?' * len(statuses))})", (job_id, *statuses)
    )


# --- settings ---

POLICIES = ("confident", "always", "never")
EVENTS = ("review", "stalled", "failed", "added")
DEFAULTS = {
    "link_policy": "confident",
    "discord_webhook": "",
    "notify": {"review": True, "stalled": True, "failed": True, "added": False},
    "stalled_hours": 6,
    "public_url": "",
    "filters": {"resolution": "", "language": ""},
    "username": "",
    "password": "",
}
_settings_file = DATA / "settings.json"


def settings() -> dict:
    try:
        s = json.loads(_settings_file.read_text())
    except (FileNotFoundError, ValueError):
        s = {}
    return {
        **DEFAULTS,
        **s,
        "notify": {**DEFAULTS["notify"], **s.get("notify", {})},
        "filters": {**DEFAULTS["filters"], **s.get("filters", {})},
    }


def public_settings() -> dict:
    s = settings()
    return {**s, "password": "", "auth": bool(s["username"] and s["password"])}


def _hash(password: str, salt: str) -> str:
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()


def save_settings(body: dict) -> dict:
    old = settings()
    policy = body.get("link_policy", old["link_policy"])
    if policy not in POLICIES:
        raise ValueError("link policy must be one of " + ", ".join(POLICIES))
    try:
        hours = min(max(float(body.get("stalled_hours", old["stalled_hours"])), 0.5), 24 * 14)
    except (TypeError, ValueError):
        raise ValueError("Stalled after must be a number of hours") from None
    hook = str(body.get("discord_webhook", old["discord_webhook"])).strip()
    if hook and not hook.startswith(DISCORD_PREFIXES):
        raise ValueError("Discord webhook must start with https://discord.com/api/webhooks/")
    username = str(body.get("username", old["username"])).strip()
    password = old["password"]
    if body.get("password"):
        salt = secrets.token_hex(8)
        password = salt + "$" + _hash(str(body["password"]), salt)
    if username and not password:
        raise ValueError("Set a password together with the username")
    s = {
        "link_policy": policy,
        "discord_webhook": hook,
        "stalled_hours": hours,
        "notify": {e: bool(body.get("notify", old["notify"]).get(e, old["notify"][e])) for e in EVENTS},
        "public_url": str(body.get("public_url", old["public_url"])).strip().rstrip("/"),
        "filters": {k: str(body.get("filters", old["filters"]).get(k, "")) for k in DEFAULTS["filters"]},
        "username": username,
        "password": password if username else "",
    }
    tmp = _settings_file.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, indent=2))
    tmp.replace(_settings_file)  # atomic, a crash never leaves half a file
    return public_settings()


def check_login(username: str, password: str) -> bool:
    s = settings()
    if not (s["username"] and s["password"]):
        return True
    salt, digest = s["password"].split("$", 1)
    return secrets.compare_digest(username, s["username"]) and secrets.compare_digest(
        _hash(password, salt), digest
    )


# --- login sessions: a signed cookie instead of the browser's own login prompt ---

SESSION_DAYS = 30


def auth_enabled() -> bool:
    s = settings()
    return bool(s["username"] and s["password"])


def _secret() -> bytes:
    f = DATA / "secret"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
        f.chmod(0o600)
    return f.read_text().encode()


def _sign(username: str, expires: int) -> str:
    # the stored password hash is signed too, so changing the login signs every browser out
    message = f"{username}|{expires}|{settings()['password']}".encode()
    return hmac.new(_secret(), message, hashlib.sha256).hexdigest()


def session_token() -> str:
    expires = int(time.time()) + SESSION_DAYS * 86400
    return f"{expires}.{_sign(settings()['username'], expires)}"


def check_session(token: str) -> bool:
    expires, _, signature = token.partition(".")
    if not expires.isdigit() or int(expires) < time.time():
        return False
    return hmac.compare_digest(signature, _sign(settings()["username"], int(expires)))
