"""Download jobs: actions from the web UI, and one thread that follows the download client and links finished files."""

import json
import threading
import time
from pathlib import Path

from magpie import plugins
from magpie.jobs import cards
from magpie.jobs.library import Library
from magpie.models import Torrent
from magpie.naming.identify import identify
from magpie.naming.plan import episode_tag, file_dest, overall, pick_root, plan, roots, show_folder, sub_lang
from magpie.plugins.services import discord, pigeon, tmdb
from magpie.plugins.services.library import sub_exts, video_exts
from magpie.store.jobs import JobStore
from magpie.store.settings import Settings

DONE = ("done", "stopped")
TRACKED = ("downloading", "review", "linked")  # statuses the worker still follows
FINISHED = ("linked", "cancelled", "error")  # statuses a job can be removed in


class Worker:
    def __init__(self, jobs: JobStore, settings: Settings, library: Library) -> None:
        self.jobs, self.settings, self.library = jobs, settings, library
        self._wake = threading.Event()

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
            plugins.client().add(url, job_id)
        except Exception as e:
            self.jobs.update(job_id, status="error", error=f"{plugins.client().label}: {e}")
        self._wake.set()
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
        self._wake.set()
        return job_id

    def import_torrent(self, torrent_hash: str) -> int:
        t = next((t for t in plugins.client().untracked() if t.hash == torrent_hash), None)
        if not t:
            raise ValueError(f"that torrent is gone from {plugins.client().label}, or magpie already follows it")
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
                raise ValueError("pick one of the library folders from Settings → Library layout")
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

    def cancel(self, job_id: int) -> None:
        """Stop and delete the download (torrent + downloaded files). Library files stay."""
        j = self.jobs.get(job_id)
        client = plugins.client()
        h = j["hash"] or next((t.hash for t in client.torrents() if t.job == job_id), None)
        if h and not j["cleaned"]:
            client.delete(h)
        self.jobs.update(
            job_id, status="linked" if j["status"] == "linked" else "cancelled", cleaned=1, speed=None
        )

    def remove(self, job_id: int) -> None:
        self.jobs.delete(job_id, FINISHED)

    def unlink(self, job_id: int) -> None:
        """Delete this job's files from the library ("delete from library"); the download is untouched."""
        j = self.jobs.get(job_id)
        for rel in j["linked"] or []:
            self.library.remove(rel)
        self.library.refresh(j["linked"] or [], added=False)
        self.jobs.update(job_id, linked=[], status="cancelled" if j["cleaned"] else "review")

    def test_webhook(self, url: str | None) -> None:
        """Sends every design with a made-up download, so you see what each event looks like"""
        s = self.settings.get()
        url = str(url or s["discord_webhook"]).strip()
        if not (discord.is_webhook(url) or pigeon.is_url(url)):
            raise ValueError("Enter a Discord webhook or pigeon URL first")
        library = plugins.mediaserver().label
        for event, card in cards.samples():
            card.buttons = cards.buttons(event, None, s["public_url"], library)
            try:
                self._send(url, card, s)
            except Exception as e:
                raise ValueError(f"Sending failed: {e}") from e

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
                self._notify(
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
        self._notify(j, "added", cards.added(j))

    def _notify(self, j: dict, event: str, card: discord.Card, once: bool = True) -> None:
        s = self.settings.get()
        if not s["notify"].get(event) or (once and event in (j["notified"] or [])):
            return
        if once:
            self.jobs.update(j["id"], notified=(j["notified"] or []) + [event])
        card.buttons = cards.buttons(event, j["id"], s["public_url"], plugins.mediaserver().label)
        try:
            self._send(s["discord_webhook"], card, s)
        except Exception as e:
            print("discord:", e)

    @staticmethod
    def _send(url: str, card: discord.Card, s: dict) -> None:
        """The Notification URL is a Discord webhook, or else pigeon's address"""
        if not url:
            return
        if discord.is_webhook(url):
            discord.send(url, card)
        else:
            pigeon.send(url, card, f"{s['public_url']}/icon.png" if s["public_url"] else None)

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
            target = self.target(j, j["match"])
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
            self._notify(j, "failed", cards.failed(j, "Download failed", j["error"]))
            return
        if t.state in ("stalled", "metadata"):
            since = j["stalled_since"] or time.time()
            self.jobs.update(job_id, stalled_since=since)
            hours = self.settings.get()["stalled_hours"]
            if time.time() - since > hours * 3600:
                self._notify(j, "stalled", cards.stalled(j, hours))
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
                self.link(job_id, t, only=ready)
                j = self.jobs.get(job_id)
        if j["status"] == "downloading" and t.state in DONE and j["files"] is not None:
            self.jobs.update(job_id, progress=1, speed=None, eta=None, finished=time.time())
            if self._should_link(j):
                try:
                    self.link(job_id, t)
                except Exception as e:
                    self.jobs.update(job_id, status="error", error=f"linking failed: {e}")
                    self._notify(self.jobs.get(job_id), "failed", cards.failed(j, "Linking failed", str(e)))
            else:
                self.jobs.update(job_id, status="review")
                j = self.jobs.get(job_id)
                self._notify(j, "review", cards.review(j))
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
                    self.adopt(t)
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
                self._notify(j, "failed", cards.failed(j, "Could not add", j["error"]))
            elif j["status"] == "linked":
                self.jobs.update(j["id"], cleaned=1)  # removed in the client by hand

    def _loop(self) -> None:
        while True:
            try:
                self.sync()
            except Exception as e:
                print("sync:", e)
            self._wake.wait(3)
            self._wake.clear()

    def start(self) -> None:
        threading.Thread(target=self._loop, daemon=True).start()
