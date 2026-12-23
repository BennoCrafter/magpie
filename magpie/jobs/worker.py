"""One thread that follows the download client and links finished files. What people do is in actions.py."""

import threading
import time

from magpie import plugins
from magpie.jobs import cards
from magpie.jobs.actions import Actions
from magpie.jobs.library import Library
from magpie.jobs.notifier import Notifier
from magpie.models import Torrent
from magpie.naming.identify import identify
from magpie.naming.plan import overall, plan
from magpie.plugins.services import tmdb
from magpie.store.jobs import JobStore
from magpie.store.settings import Settings

DONE = ("done", "stopped")
TRACKED = ("downloading", "review", "linked")  # statuses the worker still follows


class Worker:
    def __init__(
        self, jobs: JobStore, settings: Settings, library: Library, actions: Actions, notifier: Notifier
    ) -> None:
        self.jobs, self.settings, self.library = jobs, settings, library
        self.actions, self.notifier = actions, notifier

    def _should_link(self, j: dict) -> bool:
        if not any(r["dest"] and not r["skip"] for r in j["files"] or []):
            return False
        policy = self.settings.get()["link_policy"]
        return (
            bool(j["confirmed"])
            or policy == "always"
            or (policy == "confident" and j["confidence"] == "high")
        )

    def step(self, j: dict, t: Torrent) -> None:
        """Advance one job by what the download client reports for its torrent."""
        client = plugins.client()
        job_id = j["id"]
        if j["status"] == "downloading" or not j["hash"]:
            self.jobs.update(
                job_id, hash=t.hash, progress=t.progress, speed=t.speed, eta=t.eta, state=t.state
            )
        if not j["match"]:
            # shortcut: identifies inside the worker loop, so a slow LLM fallback delays other jobs' updates; move to a thread if that bites
            self.jobs.update(job_id, match=identify(j["title"]))
            j = self.jobs.get(job_id)
        if j["files"] is None and t.state != "metadata" and (files := client.files(t.hash)):
            target = self.actions.target(j, j["match"])
            rows = plan(j["match"], files, self.library.root, target)
            self.jobs.update(job_id, files=rows, confidence=overall(rows), target=target)
            j = self.jobs.get(job_id)
        if j["status"] == "downloading" and j["files"]:
            # each file's own progress, for the UI and for linking finished episodes early
            live = {f["name"]: f.get("progress", 0) for f in client.files(t.hash)}
            rows = [{**r, "progress": live.get(r["name"], r.get("progress", 0))} for r in j["files"]]
            if rows != j["files"]:
                self.jobs.update(job_id, files=rows)
                j = self.jobs.get(job_id)
        if t.state == "error":
            self.jobs.update(job_id, status="error", error=f"{client.label} reports {t.label or t.state}")
            j = self.jobs.get(job_id)
            self.notifier.notify(j, "failed", cards.failed(j, "Download failed", j["error"]))
            return
        if t.state in ("stalled", "metadata"):
            since = j["stalled_since"] or time.time()
            self.jobs.update(job_id, stalled_since=since)
            hours = self.settings.get()["stalled_hours"]
            if time.time() - since > hours * 3600:
                self.notifier.notify(j, "stalled", cards.stalled(j, hours))
        elif j["stalled_since"]:
            self.jobs.update(job_id, stalled_since=None)
        # episodes of a pack that are already complete go to the library now, if the job would be linked anyway
        if j["status"] == "downloading" and t.state not in DONE and j["files"] and self._should_link(j):
            pending = {
                r["name"]
                for r in j["files"]
                if r["dest"] and not r["skip"] and r["dest"] not in (j["linked"] or [])
            }
            ready = pending & {r["name"] for r in j["files"] if r.get("progress", 0) >= 1}
            if ready:
                self.actions.link(job_id, t, only=ready)
                j = self.jobs.get(job_id)
        if j["status"] == "downloading" and t.state in DONE and j["files"] is not None:
            self.jobs.update(job_id, progress=1, speed=None, eta=None, finished=time.time())
            if self._should_link(j):
                try:
                    self.actions.link(job_id, t)
                except Exception as e:
                    self.jobs.update(job_id, status="error", error=f"linking failed: {e}")
                    self.notifier.notify(
                        self.jobs.get(job_id), "failed", cards.failed(j, "Linking failed", str(e))
                    )
            else:
                self.jobs.update(job_id, status="review")
                j = self.jobs.get(job_id)
                self.notifier.notify(j, "review", cards.review(j))
        # seeding is done (the client stopped it) and the files are safe in the library: free the download
        if (
            j["status"] == "linked"
            and t.state == "stopped"
            and not j["cleaned"]
            and not j["imported"]
            and self.settings.get()["cleanup"]
        ):
            client.delete(t.hash)
            self.jobs.update(job_id, cleaned=1)

    def add_posters(self) -> None:
        """Jobs identified before matches kept the poster get it once (None when TMDB has none)."""
        for j in self.jobs.all():
            m = j["match"] or {}
            if m.get("id") and "poster" not in m:
                try:
                    poster = tmdb.details(m["kind"], m["id"])["poster"]
                except Exception:
                    return  # TMDB unreachable: try again next round
                self.jobs.update(j["id"], match={**m, "poster": poster})

    def sync(self) -> None:
        self.add_posters()
        client = plugins.client()
        torrents = client.torrents()
        for t in torrents:
            if t.job is None:  # tagged for magpie by hand in the client
                try:
                    self.actions.adopt(t)
                except ValueError:
                    pass  # adopted already; the client hasn't shown the new tag yet
        by_job = {t.job: t for t in torrents}
        for j in self.jobs.all(f"cleaned=0 AND status IN {TRACKED}"):
            t = by_job.get(j["id"])
            if t:
                try:
                    self.step(j, t)
                except Exception as e:
                    self.jobs.update(j["id"], error=str(e))
            elif j["status"] == "downloading" and time.time() - j["created"] > 120:
                self.jobs.update(
                    j["id"],
                    status="error",
                    error=f"torrent is not in {client.label} (dead link, or removed there)",
                )
                j = self.jobs.get(j["id"])
                self.notifier.notify(j, "failed", cards.failed(j, "Could not add", j["error"]))
            elif j["status"] == "linked":
                self.jobs.update(j["id"], cleaned=1)  # removed in the client by hand

    def _loop(self) -> None:
        failed = ""
        while True:
            try:
                self.sync()
                failed = ""
            except Exception as e:
                if str(e) != failed:  # once, not every 3 seconds
                    failed = str(e)
                    print("sync:", e)
            self.actions.wake.wait(3)
            self.actions.wake.clear()

    def start(self) -> None:
        threading.Thread(target=self._loop, daemon=True).start()
