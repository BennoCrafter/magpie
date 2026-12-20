"""Jellyfin: told which paths changed, instead of waiting for its scheduled scan."""

import threading

from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.mediaservers.base import MediaServer


@register
class Jellyfin(MediaServer):
    name = "jellyfin"
    label = "Jellyfin"
    description = "magpie tells Jellyfin which files it added, so they show up right away instead of at the next library scan."
    options = (
        Option(
            "url",
            "URL",
            "http://localhost:8096",
            "Where magpie reaches Jellyfin, e.g. http://myserver:8096.",
            env="JELLYFIN_URL",
        ),
        Option(
            "key",
            "API key",
            "",
            "Jellyfin → Dashboard → API Keys. Without one, Jellyfin finds new files at its next scheduled scan.",
            env="JELLYFIN_KEY",
            secret=True,
        ),
        Option(
            "web_url",
            "Jellyfin as you open it",
            "",
            'The address of Jellyfin in your browser, for "Open in Jellyfin" on a download. Empty: the URL above.',
            env="JELLYFIN_PUBLIC_URL",
            more=True,
        ),
        Option(
            "library",
            "Library folder as Jellyfin sees it",
            "/media",
            "magpie tells Jellyfin the paths of new files by Jellyfin's own view of the disk. If Jellyfin runs in a "
            "container, its path for magpie's library folder (Downloads → Folders) differs, e.g. magpie's "
            "/media/library is /media for Jellyfin. Suggestions are the folders of your Jellyfin libraries, without "
            "their shows/ or movies/ part.",
            env="JELLYFIN_LIBRARY",
            suggest=True,
        ),
        Option(
            "tasks",
            "Run in Jellyfin after new files",
            ["TaskExtractMediaSegments"],
            "Jellyfin tasks magpie starts once new files are in, e.g. Mediensegmente scannen for skip buttons. "
            "None ticked: off.",
            suggest=True,
            more=True,
        ),
        Option(
            "tasks_delay",
            "Wait before running them (seconds)",
            120,
            "Jellyfin first has to add the new files, which takes a minute or so. More files within this time "
            "start the tasks once.",
            min=0,
            more=True,
        ),
    )
    _timer: threading.Timer | None = None

    def _get(self, path: str, data: object = None):
        return request(
            f"{self.opt('url')}/{path}",
            data,
            headers={"Authorization": f'MediaBrowser Token="{self.opt("key")}"'},
        )

    def link(self, kind: str, tmdb_id: int) -> str | None:
        found = self._get(
            "Items?Recursive=true&Limit=1&IncludeItemTypes="
            + ("Series" if kind == "tv" else "Movie")
            + f"&AnyProviderIdEquals=Tmdb.{tmdb_id}"
        )
        items = found.get("Items") or []
        if not items:
            return None
        return f"{(self.opt('web_url') or self.opt('url')).rstrip('/')}/web/#/details?id={items[0]['Id']}"

    def test(self) -> str:
        info = self._get("System/Info")
        libraries = self._get("Library/VirtualFolders")
        return (
            f"Jellyfin {info.get('Version', '?')} ({info.get('ServerName', '')}): {len(libraries)} libraries"
        )

    def suggestions(self, key: str) -> list[str] | list[tuple[str, str]]:
        if key == "tasks":
            return [(t["Key"], t["Name"]) for t in self._get("ScheduledTasks?isHidden=false")]
        if key != "library":
            return []
        paths = {p for lib in self._get("Library/VirtualFolders") for p in lib.get("Locations", [])}
        # a library usually points at <root>/shows or <root>/movies; magpie wants <root>
        return sorted(
            {
                p.rstrip("/").rsplit("/", 1)[0] if p.rstrip("/").endswith(("/shows", "/movies")) else p
                for p in paths
            }
        )

    def updated(self, paths: list[str], added: bool = True) -> None:
        if self.opt("key") and paths:
            change = "Created" if added else "Deleted"
            request(
                f"{self.opt('url')}/Library/Media/Updated",
                {"Updates": [{"Path": f"{self.opt('library')}/{p}", "UpdateType": change} for p in paths]},
                headers={
                    "Authorization": f'MediaBrowser Token="{self.opt("key")}"',  # newer Jellyfin rejects X-Emby-Token
                    "Content-Type": "application/json",
                },
            )
            if added and self.opt("tasks"):
                if self._timer:
                    self._timer.cancel()  # a season pack arrives file by file: run once after the last
                self._timer = threading.Timer(self.opt("tasks_delay"), self.run_tasks)
                self._timer.daemon = True
                self._timer.start()

    def run_tasks(self) -> None:
        try:
            ids = {t["Key"]: t["Id"] for t in self._get("ScheduledTasks")}
        except Exception as e:  # Jellyfin's own schedule runs them later
            print("jellyfin tasks:", e)
            return
        for key in self.opt("tasks"):
            try:
                self._get(f"ScheduledTasks/Running/{ids[key]}", {})  # {} makes it a POST
            except Exception as e:  # KeyError: the task is gone, e.g. its plugin was removed
                print(f"jellyfin task {key}:", repr(e))
