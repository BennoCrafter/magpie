"""The running magpie: one of each part that holds state, built by init() from the data folder.
Other modules read them at call time (app.settings...), so tests can init() a temp folder."""

from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from magpie.jobs.actions import Actions
    from magpie.jobs.library import Library
    from magpie.jobs.notifier import Notifier
    from magpie.jobs.worker import Worker
    from magpie.store.jobs import JobStore
    from magpie.store.sessions import Sessions
    from magpie.store.settings import Settings

settings: "Settings"
jobs: "JobStore"
sessions: "Sessions"
library: "Library"
notifier: "Notifier"
actions: "Actions"
worker: "Worker"


def init(data: Path) -> None:
    global settings, jobs, sessions, library, notifier, actions, worker
    # imported here: those modules import this one
    from magpie.jobs.actions import Actions
    from magpie.jobs.library import Library
    from magpie.jobs.notifier import Notifier
    from magpie.jobs.worker import Worker
    from magpie.store.jobs import JobStore
    from magpie.store.sessions import Sessions
    from magpie.store.settings import Settings

    data.mkdir(parents=True, exist_ok=True)
    if not (data / "settings.json").exists() and not (data / "jobs.db").exists():
        (data / "settings.json").write_text(
            '{"setup_done": false}'
        )  # a new install: the UI opens the setup wizard
    settings = Settings(data / "settings.json")
    jobs = JobStore(data / "jobs.db")
    sessions = Sessions(data / "secret", settings)
    library = Library()
    notifier = Notifier(jobs, settings)
    actions = Actions(jobs, library, notifier)
    worker = Worker(jobs, settings, library, actions, notifier)
