"""Download jobs: actions from the web UI, and one worker thread that follows qBittorrent and links finished files."""

import os
import threading
import time
from pathlib import Path

import naming
import store
from services import notify, qbit, tmdb

# one mount holds both, so os.link works (hardlinks can't cross mounts or disks)
DOWNLOADS = Path(os.environ.get("DOWNLOADS", "/media/downloads"))
LIBRARY = Path(os.environ.get("LIBRARY", "/media/library"))
QBIT_DOWNLOADS = os.environ.get("QBIT_DOWNLOADS", "/downloads")  # the same folder as qBittorrent sees it
JELLYFIN_LIBRARY = os.environ.get("JELLYFIN_LIBRARY", "/media")  # LIBRARY as Jellyfin sees it

DONE_STATES = {"uploading", "stalledUP", "pausedUP", "stoppedUP", "queuedUP", "forcedUP", "checkingUP"}
STOPPED_STATES = {"pausedUP", "stoppedUP"}  # qBittorrent's share limit (ratio 1 / 7 days) stops the torrent
TRACKED = ("downloading", "review", "linked")  # statuses the worker still follows
FINISHED = ("linked", "cancelled", "error")  # statuses a job can be removed in

_wake = threading.Event()


# --- actions from the web UI ---


def add(title: str, url: str, size: int | None = None, indexer: str | None = None) -> int:
    if not (isinstance(url, str) and url.startswith(("magnet:", "http://", "https://"))):
        raise ValueError("not a torrent link")
    job_id = store.add_job(
        title=str(title), url=url, size=size, indexer=indexer, status="downloading", created=time.time()
    )
    try:
        qbit.add(url, job_id)
    except Exception as e:
        store.update_job(job_id, status="error", error=f"qBittorrent: {e}")
    _wake.set()
    return job_id


def rematch(job_id: int, body: dict) -> None:
    """The user picked another TMDB title and/or fixed season/episode numbers per file."""
    j = store.job(job_id)
    m = dict(j["match"] or {})
    if body.get("id"):
        kind = body.get("kind")
        if kind not in ("tv", "movie"):
            raise ValueError("kind must be tv or movie")
        t = tmdb.details(kind, int(body["id"]))
        m = {
            "kind": kind,
            "id": t["id"],
            "title": t["title"],
            "year": t["year"],
            "season": m.get("season"),
            "confidence": "high",
            "score": 100,
            "reasons": ["picked by you"],
        }
        rows = naming.plan(m, [{"name": f["name"], "size": f["size"]} for f in j["files"] or []], LIBRARY)
    elif not m.get("id"):
        raise ValueError("pick the right title first")
    else:
        rows = j["files"] or []  # keep earlier per-file fixes, apply only the new ones
    for fix in body.get("files", []):  # {"name", "season", "episodes": [..]} or {"name", "skip": true}
        for r in rows:
            if r["name"] == fix.get("name"):
                _fix_row(m, r, fix)
    if j["files"] is None:  # torrent metadata not there yet: the worker plans the files with this match
        store.update_job(job_id, match=m, confirmed=1)
        return
    store.update_job(job_id, match=m, files=rows, confidence=naming.overall(rows), confirmed=1)
    if j["status"] in ("review", "linked"):
        link(job_id)


def _fix_row(m: dict, row: dict, fix: dict) -> None:
    if fix.get("skip"):
        row.update(dest=None, skip="skipped by you")
        return
    path = Path(row["name"])
    if m["kind"] != "tv" or path.suffix.lower() not in naming.VIDEO | naming.SUBS:
        raise ValueError("season/episode only apply to video and subtitle files of a show")
    try:
        season, eps = int(fix["season"]), [int(e) for e in fix["episodes"]]
    except (KeyError, TypeError, ValueError):
        raise ValueError("season and episodes must be numbers") from None
    if not eps:
        raise ValueError("give at least one episode number")
    folder = naming.show_folder(LIBRARY / "shows", m)
    dest = naming.episode_dest(
        folder, naming.base_name(m), season, eps, naming.sub_lang(path), path.suffix.lower()
    )
    row.update(dest=dest, skip=None, season=season, episodes=eps, confidence="high", reason=None)


def confirm(job_id: int) -> None:
    j = store.job(job_id)
    if not (j["match"] or {}).get("id"):
        raise ValueError("pick the right title first")
    store.update_job(job_id, confirmed=1)
    if j["status"] == "review":
        link(job_id)


def cancel(job_id: int) -> None:
    """Stop and delete the download (torrent + downloaded files). Library files stay."""
    j = store.job(job_id)
    h = j["hash"] or next((t["hash"] for t in qbit.torrents() if qbit.job_id(t) == job_id), None)
    if h and not j["cleaned"]:
        qbit.delete(h)
    store.update_job(
        job_id, status="linked" if j["status"] == "linked" else "cancelled", cleaned=1, speed=None
    )


def remove(job_id: int) -> None:
    store.delete_job(job_id, FINISHED)


def unlink(job_id: int) -> None:
    """Delete this job's files from the library ("delete from library"); the download is untouched."""
    j = store.job(job_id)
    for rel in j["linked"] or []:
        _remove_from_library(rel)
    _jellyfin(j["linked"] or [])
    store.update_job(job_id, linked=[], status="cancelled" if j["cleaned"] else "review")


def test_webhook(url: str | None) -> None:
    url = str(url or store.settings()["discord_webhook"]).strip()
    if not url.startswith(notify.DISCORD_PREFIXES):
        raise ValueError("Enter a Discord webhook URL first")
    try:
        notify.discord(url, "👋 magpie test message: notifications reach this channel.")
    except Exception as e:
        raise ValueError(f"Discord refused it: {e}") from e


# --- library ---


def _source(t: dict, name: str) -> Path:
    """Where qBittorrent put a torrent file, as this container sees it."""
    rel = (
        Path(t["save_path"]).relative_to(QBIT_DOWNLOADS)
        if t["save_path"].startswith(QBIT_DOWNLOADS)
        else Path()
    )
    return DOWNLOADS / rel / name


def _hardlink(src: Path, dest: Path) -> None:
    """Replaces what's at dest atomically, so an upgrade never leaves the episode missing (and keeps Jellyfin's watch state)."""
    if dest.exists() and dest.samefile(src):
        return  # already linked (an episode linked early); rename() would leave the tmp link behind
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".magpie-tmp")
    tmp.unlink(missing_ok=True)
    os.link(src, tmp)
    tmp.replace(dest)


def _remove_from_library(rel: str) -> None:
    (LIBRARY / rel).unlink(missing_ok=True)
    for d in (LIBRARY / rel).parents:  # drop folders that became empty, never the library roots
        if d in (LIBRARY, LIBRARY / "shows", LIBRARY / "movies") or any(d.iterdir()):
            break
        d.rmdir()


def _jellyfin(paths: list[str]) -> None:
    try:
        notify.jellyfin_updated([f"{JELLYFIN_LIBRARY}/{rel}" for rel in paths])
    except Exception as e:  # files are in place either way; Jellyfin's scheduled scan finds them later
        print("jellyfin:", e)


def link(job_id: int, t: dict | None = None, only: set[str] | None = None) -> None:
    """Hardlink planned files into the library.
    only: names of files that already finished while the rest of the torrent still downloads."""
    j = store.job(job_id)
    t = t or next((t for t in qbit.torrents() if t["hash"] == j["hash"]), None)
    if not t:
        raise ValueError("the torrent is gone from qBittorrent")
    partial = only is not None
    made = list(j["linked"] or []) if partial else []
    new = []
    for r in j["files"] or []:
        if not r["dest"] or r["skip"] or (partial and (r["name"] not in only or r["dest"] in made)):
            continue
        _hardlink(_source(t, r["name"]), LIBRARY / r["dest"])
        made.append(r["dest"])
        new.append(r["dest"])
    if partial:
        _jellyfin(new)
        store.update_job(job_id, linked=made)
        eps = [
            r
            for r in j["files"]
            if r["dest"] in new and r.get("episodes") and Path(r["dest"]).suffix in naming.VIDEO
        ]
        if eps:
            tags = ", ".join(naming.episode_tag(r["season"], r["episodes"]) for r in eps)
            title = (j["match"] or {}).get("title") or j["title"]
            _notify(j, "added", f"✅ In Jellyfin now: {title} {tags}", once=False)
        return
    for old in set(j["linked"] or []) - set(made):  # a re-match moved files: drop the old names
        (LIBRARY / old).unlink(missing_ok=True)
    _jellyfin(made)
    store.update_job(job_id, status="linked", linked=made, finished=j["finished"] or time.time(), error=None)
    _notify(store.job(job_id), "added", f"✅ Added to Jellyfin: {naming.label(j['match'], j['title'])}")


# --- the worker ---


def _notify(j: dict, event: str, text: str, once: bool = True) -> None:
    s = store.settings()
    if not s["notify"].get(event) or (once and event in (j["notified"] or [])):
        return
    if once:
        store.update_job(j["id"], notified=(j["notified"] or []) + [event])
    url = f"\n{s['public_url']}/#job-{j['id']}" if s["public_url"] else ""
    try:
        notify.discord(s["discord_webhook"], f"{text}{url}")
    except Exception as e:
        print("discord:", e)


def _should_link(j: dict) -> bool:
    if not any(r["dest"] and not r["skip"] for r in j["files"] or []):
        return False
    policy = store.settings()["link_policy"]
    return bool(j["confirmed"]) or policy == "always" or (policy == "confident" and j["confidence"] == "high")


def step(j: dict, t: dict) -> None:
    """Advance one job by what qBittorrent reports for its torrent."""
    job_id = j["id"]
    if j["status"] == "downloading" or not j["hash"]:
        store.update_job(
            job_id, hash=t["hash"], progress=t["progress"], speed=t["dlspeed"], eta=t["eta"], state=t["state"]
        )
    if not j["match"]:
        # shortcut: identifies inside the worker loop, so a slow LLM fallback delays other jobs' updates; move to a thread if that bites
        store.update_job(job_id, match=naming.identify(j["title"]))
        j = store.job(job_id)
    if j["files"] is None and t["state"] != "metaDL" and (files := qbit.files(t["hash"])):
        rows = naming.plan(j["match"], files, LIBRARY)
        store.update_job(job_id, files=rows, confidence=naming.overall(rows))
        j = store.job(job_id)
    if j["status"] == "downloading" and j["files"]:
        # each file's own progress, for the UI and for linking finished episodes early
        live = {f["name"]: f.get("progress", 0) for f in qbit.files(t["hash"])}
        rows = [{**r, "progress": live.get(r["name"], r.get("progress", 0))} for r in j["files"]]
        if rows != j["files"]:
            store.update_job(job_id, files=rows)
            j = store.job(job_id)
    if t["state"] in ("error", "missingFiles"):
        store.update_job(job_id, status="error", error=f"qBittorrent reports {t['state']}")
        _notify(store.job(job_id), "failed", f"❌ Download failed: {j['title']}")
        return
    if t["state"] in ("stalledDL", "metaDL"):
        since = j["stalled_since"] or time.time()
        store.update_job(job_id, stalled_since=since)
        hours = store.settings()["stalled_hours"]
        if time.time() - since > hours * 3600:
            _notify(j, "stalled", f"⏸️ No progress for {hours:g} h: {j['title']}")
    elif j["stalled_since"]:
        store.update_job(job_id, stalled_since=None)
    # episodes of a pack that are already complete go to Jellyfin now, if the job would be linked anyway
    if j["status"] == "downloading" and t["state"] not in DONE_STATES and j["files"] and _should_link(j):
        pending = {
            r["name"]
            for r in j["files"]
            if r["dest"] and not r["skip"] and r["dest"] not in (j["linked"] or [])
        }
        ready = pending & {r["name"] for r in j["files"] if r.get("progress", 0) >= 1}
        if ready:
            link(job_id, t, only=ready)
            j = store.job(job_id)
    if j["status"] == "downloading" and t["state"] in DONE_STATES and j["files"] is not None:
        store.update_job(job_id, progress=1, speed=None, eta=None, finished=time.time())
        if _should_link(j):
            try:
                link(job_id, t)
            except Exception as e:
                store.update_job(job_id, status="error", error=f"linking failed: {e}")
                _notify(store.job(job_id), "failed", f"❌ Linking failed: {j['title']}: {e}")
        else:
            store.update_job(job_id, status="review")
            reasons = "; ".join((j["match"] or {}).get("reasons") or []) or "please check the match"
            _notify(
                store.job(job_id),
                "review",
                f"🔎 Needs review: {j['title']} → {naming.label(j['match'], j['title'])} ({reasons})",
            )
    # seeding is done (qBittorrent stopped it) and the files are safe in the library: free the download
    if j["status"] == "linked" and t["state"] in STOPPED_STATES and not j["cleaned"]:
        qbit.delete(t["hash"])
        store.update_job(job_id, cleaned=1)


def sync() -> None:
    by_job = {qbit.job_id(t): t for t in qbit.torrents()}
    for j in store.jobs(f"cleaned=0 AND status IN {TRACKED}"):
        t = by_job.get(j["id"])
        if t:
            try:
                step(j, t)
            except Exception as e:
                store.update_job(j["id"], error=str(e))
        elif j["status"] == "downloading" and time.time() - j["created"] > 120:
            store.update_job(
                j["id"], status="error", error="torrent is not in qBittorrent (dead link, or removed there)"
            )
            _notify(store.job(j["id"]), "failed", f"❌ Could not add: {j['title']}")
        elif j["status"] == "linked":
            store.update_job(j["id"], cleaned=1)  # removed in qBittorrent by hand


def _loop() -> None:
    while True:
        try:
            sync()
        except Exception as e:
            print("sync:", e)
        _wake.wait(3)
        _wake.clear()


def start() -> None:
    threading.Thread(target=_loop, daemon=True).start()
