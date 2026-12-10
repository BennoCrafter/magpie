"""Download jobs (SQLite) and settings (JSON) under data/; one worker thread follows qBittorrent and links finished files."""

import hashlib
import json
import os
import secrets
import sqlite3
import threading
import time
from pathlib import Path

import clients
import identify

DATA = Path(os.environ.get("MAGPIE_DATA", Path(__file__).parent / "data"))
DATA.mkdir(parents=True, exist_ok=True)
# one mount holds both, so os.link works (hardlinks can't cross mounts or disks)
DOWNLOADS = Path(os.environ.get("DOWNLOADS", "/media/downloads"))
LIBRARY = Path(os.environ.get("LIBRARY", "/media/library"))
QBIT_DOWNLOADS = os.environ.get("QBIT_DOWNLOADS", "/downloads")  # the same folder as qBittorrent sees it
JELLYFIN_LIBRARY = os.environ.get("JELLYFIN_LIBRARY", "/media")  # LIBRARY as Jellyfin sees it
POLICIES = ("confident", "always", "never")
EVENTS = ("review", "stalled", "failed", "added")
DEFAULTS = {"link_policy": "confident", "discord_webhook": "", "notify": {"review": True, "stalled": True, "failed": True,
            "added": False}, "stalled_hours": 6, "public_url": "", "filters": {"resolution": "", "language": ""},
            "username": "", "password": ""}
DONE_STATES = {"uploading", "stalledUP", "pausedUP", "stoppedUP", "queuedUP", "forcedUP", "checkingUP"}
STOPPED_STATES = {"pausedUP", "stoppedUP"}  # qBittorrent's share limit (ratio 1 / 7 days) stops the torrent

_settings_file = DATA / "settings.json"
_lock = threading.Lock()
_wake = threading.Event()

db = sqlite3.connect(DATA / "jobs.db", check_same_thread=False, isolation_level=None)
db.row_factory = sqlite3.Row
db.executescript("""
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
JSON_COLS = ("match", "files", "linked", "notified")


def q(sql, *args):
    with _lock:
        rows = [dict(r) for r in db.execute(sql, args)]
    for r in rows:
        for c in JSON_COLS:
            if c in r:
                r[c] = json.loads(r[c]) if r[c] else None
    return rows


def x(sql, *args):
    with _lock:
        return db.execute(sql, args).lastrowid


def set_job(jid, **cols):
    cols = {k: json.dumps(v) if k in JSON_COLS and v is not None else v for k, v in cols.items()}
    x(f"UPDATE jobs SET {', '.join(f'{k}=?' for k in cols)} WHERE id=?", *cols.values(), jid)


def job(jid):
    rows = q("SELECT * FROM jobs WHERE id=?", jid)
    if not rows:
        raise ValueError("no such job")
    return rows[0]


# --- settings ---

def get_settings():
    try:
        s = json.loads(_settings_file.read_text())
    except (FileNotFoundError, ValueError):
        s = {}
    return {**DEFAULTS, **s, "notify": {**DEFAULTS["notify"], **s.get("notify", {})},
            "filters": {**DEFAULTS["filters"], **s.get("filters", {})}}


def public_settings():
    s = get_settings()
    return {**s, "password": "", "auth": bool(s["username"] and s["password"])}


def save_settings(body):
    old = get_settings()
    policy = body.get("link_policy", old["link_policy"])
    if policy not in POLICIES:
        raise ValueError("link policy must be one of " + ", ".join(POLICIES))
    try:
        hours = min(max(float(body.get("stalled_hours", old["stalled_hours"])), 0.5), 24 * 14)
    except (TypeError, ValueError):
        raise ValueError("Stalled after must be a number of hours")
    hook = str(body.get("discord_webhook", old["discord_webhook"])).strip()
    if hook and not hook.startswith(("https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/")):
        raise ValueError("Discord webhook must start with https://discord.com/api/webhooks/")
    username = str(body.get("username", old["username"])).strip()
    password = old["password"]
    if body.get("password"):
        salt = secrets.token_hex(8)
        password = salt + "$" + hashlib.scrypt(str(body["password"]).encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()
    if username and not password:
        raise ValueError("Set a password together with the username")
    s = {"link_policy": policy, "discord_webhook": hook, "stalled_hours": hours,
         "notify": {e: bool(body.get("notify", old["notify"]).get(e, old["notify"][e])) for e in EVENTS},
         "public_url": str(body.get("public_url", old["public_url"])).strip().rstrip("/"),
         "filters": {k: str(body.get("filters", old["filters"]).get(k, "")) for k in DEFAULTS["filters"]},
         "username": username, "password": password if username else ""}
    tmp = _settings_file.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, indent=2))
    tmp.replace(_settings_file)  # atomic, a crash never leaves half a file
    return public_settings()


def test_webhook(url):
    url = str(url or get_settings()["discord_webhook"]).strip()
    if not url.startswith(("https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/")):
        raise ValueError("Enter a Discord webhook URL first")
    try:
        clients.discord(url, "👋 magpie test message: notifications reach this channel.")
    except Exception as e:
        raise ValueError(f"Discord refused it: {e}")


def check_login(username, password):
    s = get_settings()
    if not (s["username"] and s["password"]):
        return True
    salt, digest = s["password"].split("$", 1)
    given = hashlib.scrypt(password.encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()
    return secrets.compare_digest(username, s["username"]) and secrets.compare_digest(given, digest)


# --- actions from the web UI ---

def add(title, url, size=None, indexer=None):
    if not (isinstance(url, str) and url.startswith(("magnet:", "http://", "https://"))):
        raise ValueError("not a torrent link")
    jid = x("INSERT INTO jobs (title, url, size, indexer, status, created) VALUES (?,?,?,?,'downloading',?)",
            str(title), url, size, indexer, time.time())
    try:
        clients.add_torrent(url, f"magpie,g{jid}")
    except Exception as e:
        set_job(jid, status="error", error=f"qBittorrent: {e}")
    _wake.set()
    return jid


def rematch(jid, body):
    """The user picked another TMDB title and/or fixed season/episode numbers per file."""
    j = job(jid)
    m = dict(j["match"] or {})
    if body.get("id"):
        kind = body.get("kind")
        if kind not in ("tv", "movie"):
            raise ValueError("kind must be tv or movie")
        r = clients.tmdb(f"{kind}/{int(body['id'])}")
        date = r.get("first_air_date") or r.get("release_date") or ""
        m = {"kind": kind, "id": r["id"], "title": r.get("name") or r.get("title"),
             "year": int(date[:4]) if date[:4].isdigit() else None, "season": m.get("season")}
        m.update(confidence="high", reasons=["picked by you"])
        rows = identify.plan(m, [{"name": f["name"], "size": f["size"]} for f in j["files"] or []], LIBRARY)
    elif not m.get("id"):
        raise ValueError("pick the right title first")
    else:
        rows = j["files"] or []  # keep earlier per-file fixes, apply only the new ones
    for fix in body.get("files", []):  # {"name", "season", "episodes": [..]} or {"name", "skip": true}
        for r in rows:
            if r["name"] == fix.get("name"):
                fix_row(m, r, fix)
    if j["files"] is None:  # torrent metadata not there yet: the worker plans the files with this match
        set_job(jid, match=m, confirmed=1)
        return
    set_job(jid, match=m, files=rows, confidence=identify.overall(rows), confirmed=1)
    if j["status"] in ("review", "linked"):
        link(jid)


def fix_row(m, r, fix):
    if fix.get("skip"):
        r.update(dest=None, skip="skipped by you")
        return
    path = Path(r["name"])
    if m["kind"] != "tv" or path.suffix.lower() not in identify.VIDEO | identify.SUBS:
        raise ValueError("season/episode only apply to video and subtitle files of a show")
    try:
        season, eps = int(fix["season"]), [int(e) for e in fix["episodes"]]
    except (KeyError, TypeError, ValueError):
        raise ValueError("season and episodes must be numbers")
    if not eps:
        raise ValueError("give at least one episode number")
    folder = identify.show_folder(LIBRARY / "shows", m)
    dest = identify.episode_dest(folder, identify.base_name(m), season, eps, identify.sub_lang(path), path.suffix.lower())
    r.update(dest=dest, skip=None, season=season, episodes=eps, confidence="high", reason=None)


def confirm(jid):
    j = job(jid)
    if not j["match"] or not j["match"].get("id"):
        raise ValueError("pick the right title first")
    set_job(jid, confirmed=1)
    if j["status"] == "review":
        link(jid)


def cancel(jid):
    """Stop and delete the download (torrent + downloaded files). Library files stay."""
    j = job(jid)
    h = j["hash"] or next((t["hash"] for t in clients.torrents() if f"g{jid}" in tags(t)), None)
    if h and not j["cleaned"]:
        clients.delete_torrent(h)
    set_job(jid, status="cancelled" if j["status"] != "linked" else "linked", cleaned=1, speed=None)


def remove(jid):
    x("DELETE FROM jobs WHERE id=? AND status IN ('linked','cancelled','error')", jid)


def unlink(jid):
    """Delete this job's files from the library ("delete from library"); the download is untouched."""
    j = job(jid)
    for rel in j["linked"] or []:
        (LIBRARY / rel).unlink(missing_ok=True)
        for d in (LIBRARY / rel).parents:  # drop folders that became empty, never the library roots
            if d in (LIBRARY, LIBRARY / "shows", LIBRARY / "movies") or any(d.iterdir()):
                break
            d.rmdir()
    jellyfin(j["linked"] or [])
    set_job(jid, linked=[], status="review" if not j["cleaned"] else "cancelled")


# --- the worker ---

def notify(j, event, text, once=True):
    s = get_settings()
    if not s["notify"].get(event) or (once and event in (j["notified"] or [])):
        return
    if once:
        set_job(j["id"], notified=(j["notified"] or []) + [event])
    link = f"\n{s['public_url']}/#job-{j['id']}" if s["public_url"] else ""
    try:
        clients.discord(s["discord_webhook"], f"{text}{link}")
    except Exception as e:
        print("discord:", e)


def source(t, name):
    """Where qBittorrent put a torrent file, as this container sees it."""
    rel = Path(t["save_path"]).relative_to(QBIT_DOWNLOADS) if t["save_path"].startswith(QBIT_DOWNLOADS) else Path()
    return DOWNLOADS / rel / name


def link(jid, t=None, only=None):
    """Hardlink planned files into the library; replaces what's at the same path (keeps Jellyfin's watch state).
    only: names of files that already finished while the rest of the torrent still downloads."""
    j = job(jid)
    t = t or next((t for t in clients.torrents() if t["hash"] == j["hash"]), None)
    if not t:
        raise ValueError("the torrent is gone from qBittorrent")
    made = list(j["linked"] or []) if only is not None else []
    new = []
    for r in j["files"] or []:
        if not r["dest"] or r["skip"] or (only is not None and (r["name"] not in only or r["dest"] in made)):
            continue
        src, dest = source(t, r["name"]), LIBRARY / r["dest"]
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_name(dest.name + ".magpie-tmp")
        tmp.unlink(missing_ok=True)
        os.link(src, tmp)
        tmp.replace(dest)  # atomic swap, an upgrade never leaves the episode missing
        made.append(r["dest"])
        new.append(r["dest"])
    if only is not None:
        jellyfin(new)
        set_job(jid, linked=made)
        eps = [r for r in j["files"] if r["dest"] in new and r.get("episodes") and Path(r["dest"]).suffix in identify.VIDEO]
        if eps:
            tags = ", ".join(f"S{r['season']:02d}" + "-".join(f"E{e:02d}" for e in r["episodes"]) for r in eps)
            notify(j, "added", f"✅ In Jellyfin now: {(j['match'] or {}).get('title') or j['title']} {tags}", once=False)
        return
    for old in set(j["linked"] or []) - set(made):  # a re-match moved files: drop the old names
        (LIBRARY / old).unlink(missing_ok=True)
    jellyfin(made)
    set_job(jid, status="linked", linked=made, finished=j["finished"] or time.time(), error=None)
    notify(job(jid), "added", f"✅ Added to Jellyfin: {describe(j)}")


def jellyfin(paths):
    try:
        clients.jellyfin_updated([f"{JELLYFIN_LIBRARY}/{rel}" for rel in paths])
    except Exception as e:  # files are in place either way; Jellyfin's scheduled scan finds them later
        print("jellyfin:", e)


def describe(j):
    m = j["match"] or {}
    if not m.get("id"):
        return j["title"]
    s = f"{m['title']} ({m['year']})" if m.get("year") else m["title"]
    return s + (f" S{m['season']:02d}" if m.get("season") is not None else "")


def should_link(j):
    if not any(r["dest"] and not r["skip"] for r in j["files"] or []):
        return False
    policy = get_settings()["link_policy"]
    return bool(j["confirmed"]) or policy == "always" or (policy == "confident" and j["confidence"] == "high")


def step(j, t):
    jid = j["id"]
    if j["status"] == "downloading" or not j["hash"]:
        set_job(jid, hash=t["hash"], progress=t["progress"], speed=t["dlspeed"], eta=t["eta"], state=t["state"])
    if not j["match"]:
        # shortcut: identifies inside the worker loop, so a slow LLM fallback delays other jobs' updates; move to a thread if that bites
        m = identify.identify(j["title"])
        set_job(jid, match=m)
        j = job(jid)
    if j["files"] is None and t["state"] != "metaDL" and (files := clients.torrent_files(t["hash"])):
        rows = identify.plan(j["match"], files, LIBRARY)
        set_job(jid, files=rows, confidence=identify.overall(rows))
        j = job(jid)
    if t["state"] in ("error", "missingFiles"):
        set_job(jid, status="error", error=f"qBittorrent reports {t['state']}")
        notify(job(jid), "failed", f"❌ Download failed: {j['title']}")
        return
    if t["state"] in ("stalledDL", "metaDL"):
        since = j["stalled_since"] or time.time()
        set_job(jid, stalled_since=since)
        if time.time() - since > get_settings()["stalled_hours"] * 3600:
            notify(j, "stalled", f"⏸️ No progress for {get_settings()['stalled_hours']:g} h: {j['title']}")
    elif j["stalled_since"]:
        set_job(jid, stalled_since=None)
    # episodes of a pack that are already complete go to Jellyfin now, if the job would be linked anyway
    if j["status"] == "downloading" and t["state"] not in DONE_STATES and j["files"] and should_link(j):
        pending = {r["name"] for r in j["files"] if r["dest"] and not r["skip"] and r["dest"] not in (j["linked"] or [])}
        ready = pending & {f["name"] for f in clients.torrent_files(t["hash"]) if f.get("progress", 0) >= 1}
        if ready:
            link(jid, t, only=ready)
            j = job(jid)
    if j["status"] == "downloading" and t["state"] in DONE_STATES and j["files"] is not None:
        set_job(jid, progress=1, speed=None, eta=None, finished=time.time())
        if should_link(j):
            try:
                link(jid, t)
            except Exception as e:
                set_job(jid, status="error", error=f"linking failed: {e}")
                notify(job(jid), "failed", f"❌ Linking failed: {j['title']}: {e}")
        else:
            set_job(jid, status="review")
            reasons = "; ".join((j["match"] or {}).get("reasons") or []) or "please check the match"
            notify(job(jid), "review", f"🔎 Needs review: {j['title']} → {describe(j)} ({reasons})")
    # seeding is done (qBittorrent stopped it) and the files are safe in the library: free the download
    if j["status"] == "linked" and t["state"] in STOPPED_STATES and not j["cleaned"]:
        clients.delete_torrent(t["hash"])
        set_job(jid, cleaned=1)


def tags(t):
    return [tag.strip() for tag in t["tags"].split(",")]  # qBittorrent joins them with ", "


def sync():
    by_tag = {}
    for t in clients.torrents():
        for tag in tags(t):
            if tag.startswith("g") and tag[1:].isdigit():
                by_tag[int(tag[1:])] = t
    for j in q("SELECT * FROM jobs WHERE cleaned=0 AND status IN ('downloading','review','linked')"):
        t = by_tag.get(j["id"])
        if t:
            try:
                step(j, t)
            except Exception as e:
                set_job(j["id"], error=str(e))
        elif j["status"] == "downloading" and time.time() - j["created"] > 120:
            set_job(j["id"], status="error", error="torrent is not in qBittorrent (dead link, or removed there)")
            notify(job(j["id"]), "failed", f"❌ Could not add: {j['title']}")
        elif j["status"] == "linked":
            set_job(j["id"], cleaned=1)  # removed in qBittorrent by hand


def loop():
    while True:
        try:
            sync()
        except Exception as e:
            print("sync:", e)
        _wake.wait(3)
        _wake.clear()


def start():
    threading.Thread(target=loop, daemon=True).start()
