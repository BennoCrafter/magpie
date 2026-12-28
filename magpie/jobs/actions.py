"""What people do with download jobs in the web UI: add, import, fix the match, approve, cancel, take out of the library."""

import json
import threading
import time
from pathlib import Path

from magpie import app, plugins
from magpie.jobs import cards
from magpie.jobs.library import Library
from magpie.jobs.notifier import Notifier
from magpie.models import Torrent
from magpie.naming.plan import episode_tag, file_dest, overall, pick_root, plan, roots, show_folder, sub_lang
from magpie.plugins.services import tmdb
from magpie.plugins.services.library import sub_exts, video_exts
from magpie.store.jobs import JobStore

FINISHED = ("linked", "cancelled", "error")  # statuses a job can be removed in


def seed_rule(indexer: str | None) -> dict | None:
    """How long to seed a release from this indexer; None: as the download client is set."""
    s = app.settings.get()
    name = (indexer or "").lower()
    rule = next((r for r in s["seed_rules"] if r["indexer"].lower() == name), s["seed_default"])
    return None if rule["until"] == "client" else rule


class Actions:
    def __init__(self, jobs: JobStore, library: Library, notifier: Notifier) -> None:
        self.jobs, self.library, self.notifier = jobs, library, notifier
        self.wake = threading.Event()  # a new job: the worker looks at once

    def add(
        self,
        title: str,
        url: str,
        size: int | None = None,
        indexer: str | None = None,
        categories: list[str] | None = None,
    ) -> int:
        if not (isinstance(url, str) and url.startswith(("magnet:", "http://", "https://"))):
            raise ValueError("not a torrent link")
        if not isinstance(categories, list):
            categories = []
        job_id = self.jobs.add(
            title=str(title),
            url=url,
            size=size,
            indexer=indexer,
            categories=json.dumps([str(c) for c in categories]),
            status="downloading",
            created=time.time(),
        )
        try:
            plugins.client().add(url, job_id, seed_rule(indexer))
        except Exception as e:
            self.jobs.update(job_id, status="error", error=f"{plugins.client().label}: {e}")
        self.wake.set()
        return job_id

    def adopt(self, t: Torrent) -> int:
        """Follow a torrent added in the download client by hand, like one magpie added."""
        # any job but a cancelled one: an import that failed stays as an error instead of failing again every sync
        if self.jobs.all("hash=? AND status != 'cancelled'", t.hash):
            raise ValueError("magpie already follows this torrent")
        job_id = self.jobs.add(
            title=t.name,
            url="",
            size=t.size,
            hash=t.hash,
            categories="[]",
            status="downloading",
            created=time.time(),
            imported=1,
        )
        try:
            plugins.client().adopt(t.hash, job_id)
        except Exception as e:
            self.jobs.update(job_id, status="error", error=f"{plugins.client().label}: {e}")
        self.wake.set()
        return job_id

    def import_torrent(self, torrent_hash: str) -> int:
        t = next((t for t in plugins.client().untracked() if t.hash == torrent_hash), None)
        if not t:
            raise ValueError(
                f"that torrent is gone from {plugins.client().label}, or magpie already follows it"
            )
        return self.adopt(t)

    @staticmethod
    def target(j: dict, m: dict) -> str:
        """The library folder a job goes to: picked in the review, else by the folder rules."""
        return j["target"] or pick_root(m.get("kind", "movie"), j["categories"], j["indexer"])

    def rematch(self, job_id: int, body: dict) -> None:
        """The user picked another TMDB title, another library folder and/or fixed season/episode numbers per
        file."""
        j = self.jobs.get(job_id)
        m = dict(j["match"] or {})
        target = (
            None if body.get("id") else j["target"]
        )  # another title may be the other kind: the rules again
        if "target" in body:
            if body["target"] not in roots():
                raise ValueError("pick one of the library folders from Settings → Library")
            target = body["target"]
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
                "poster": t["poster"],
            }
        elif not m.get("id"):
            raise ValueError("pick the right title first")
        target = target or pick_root(m["kind"], j["categories"], j["indexer"])
        if body.get("id") or "target" in body:
            files = [{"name": f["name"], "size": f["size"]} for f in j["files"] or []]
            rows = plan(m, files, self.library.root, target)
        else:
            rows = j["files"] or []  # keep earlier per-file fixes, apply only the new ones
        for fix in body.get("files", []):  # {"name", "season", "episodes": [..]} or {"name", "skip": true}
            for r in rows:
                if r["name"] == fix.get("name"):
                    self._fix_row(m, r, fix, target)
        if j["files"] is None:  # torrent metadata not there yet: the worker plans the files with this match
            self.jobs.update(job_id, match=m, target=target, confirmed=1)
            return
        self.jobs.update(job_id, match=m, target=target, files=rows, confidence=overall(rows), confirmed=1)
        if j["status"] in ("review", "linked"):
            self.link(job_id)

    def _fix_row(self, m: dict, row: dict, fix: dict, target: str) -> None:
        if fix.get("skip"):
            row.update(dest=None, skip="skipped by you")
            return
        path = Path(row["name"])
        if m["kind"] != "tv" or path.suffix.lower() not in video_exts() | sub_exts():
            raise ValueError("season/episode only apply to video and subtitle files of a show")
        try:
            season, eps = int(fix["season"]), [int(e) for e in fix["episodes"]]
        except (KeyError, TypeError, ValueError):
            raise ValueError("season and episodes must be numbers") from None
        if not eps:
            raise ValueError("give at least one episode number")
        folder = show_folder(self.library.root / target, m)
        dest = file_dest(m, target, folder, sub_lang(path), path.suffix.lower(), season, eps)
        row.update(dest=dest, skip=None, season=season, episodes=eps, confidence="high", reason=None)

    def confirm(self, job_id: int) -> None:
        j = self.jobs.get(job_id)
        if not (j["match"] or {}).get("id"):
            raise ValueError("pick the right title first")
        self.jobs.update(job_id, confirmed=1)
        if j["status"] == "review":
            self.link(job_id)

    def cancel(self, job_id: int) -> dict:
        """Stop and delete the download (torrent + downloaded files). Library files stay. The job is cancelled even
        when the client can't delete the torrent; "warning" then says so."""
        j = self.jobs.get(job_id)
        client = plugins.client()
        warning = None
        if not j["cleaned"]:
            try:
                h = j["hash"] or next((t.hash for t in client.torrents() if t.job == job_id), None)
                if h:
                    client.delete(h)
                elif j["status"] == "downloading":  # just added: the client may still be fetching it
                    warning = f"{client.label} doesn't list the torrent yet. If it shows up there, delete it by hand."
            except Exception as e:
                if j["status"] == "linked":  # nothing to cancel but the torrent itself
                    raise
                warning = f"The torrent may still be in {client.label}: {e}"
        self.jobs.update(
            job_id, status="linked" if j["status"] == "linked" else "cancelled", cleaned=1, speed=None
        )
        return {"warning": warning}

    def remove(self, job_id: int) -> None:
        self.jobs.delete(job_id, FINISHED)

    def unlink(self, job_id: int) -> None:
        """Delete this job's files from the library ("delete from library"); the download is untouched."""
        j = self.jobs.get(job_id)
        for rel in j["linked"] or []:
            self.library.remove(rel)
        self.library.refresh(j["linked"] or [], added=False)
        self.jobs.update(job_id, linked=[], status="cancelled" if j["cleaned"] else "review")

    def link(self, job_id: int, t: Torrent | None = None, only: set[str] | None = None) -> None:
        """Hardlink planned files into the library.
        only: names of files that already finished while the rest of the torrent still downloads."""
        j = self.jobs.get(job_id)
        t = t or next((t for t in plugins.client().torrents() if t.hash == j["hash"]), None)
        if not t:
            raise ValueError(f"the torrent is gone from {plugins.client().label}")
        partial = only is not None
        made = list(j["linked"] or []) if partial else []
        new = []
        for r in j["files"] or []:
            if not r["dest"] or r["skip"] or (partial and (r["name"] not in only or r["dest"] in made)):
                continue
            self.library.link(self.library.source(t, r["name"]), r["dest"])
            made.append(r["dest"])
            new.append(r["dest"])
        if partial:
            self.library.refresh(new)
            self.jobs.update(job_id, linked=made)
            eps = [
                r
                for r in j["files"]
                if r["dest"] in new and r.get("episodes") and Path(r["dest"]).suffix in video_exts()
            ]
            if eps:
                tags = ", ".join(episode_tag(r["season"], r["episodes"]) for r in eps)
                # the size of these episodes, not of the whole pack
                self.notifier.notify(
                    j, "added", cards.added({**j, "size": sum(r["size"] for r in eps)}, tags), once=False
                )
            return
        for old in set(j["linked"] or []) - set(made):  # a re-match moved files: drop the old names
            self.library.remove(old)
        self.library.refresh(made)
        self.jobs.update(
            job_id, status="linked", linked=made, finished=j["finished"] or time.time(), error=None
        )
        j = self.jobs.get(job_id)
        self.notifier.notify(j, "added", cards.added(j))
