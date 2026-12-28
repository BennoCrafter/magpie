"""What each API path does. Handlers get the query (GET) or the JSON body (POST) and return JSON."""

import os
import urllib.error
from pathlib import Path

from magpie import app, plugins
from magpie.naming.plan import examples, roots
from magpie.plugins import search
from magpie.plugins.filters.builtin import custom as custom_filters
from magpie.plugins.services import library

VERSION = os.environ.get("MAGPIE_VERSION", "dev")  # the release tag, set by the image build


def add_job(body: dict) -> dict:
    return {
        "id": app.actions.add(
            body.get("title", ""),
            body.get("url"),
            body.get("size"),
            body.get("indexer"),
            body.get("categories"),
        )
    }


def layout(body: dict) -> dict:
    """Settings → Library layout: example paths for the unsaved values, or what's wrong; and the folders to pick
    from: shows, movies, the rules' and what else is in the library."""
    config = app.settings.draft_plugin("service", "layout", body.get("values") or {})
    top = Path(library.lib("library"))
    on_disk = (
        sorted(d.name for d in top.iterdir() if d.is_dir() and not d.name.startswith("."))
        if top.is_dir()
        else []
    )
    folders = list(dict.fromkeys(roots() + on_disk))
    try:
        return {"examples": examples(config), "folders": folders}
    except ValueError as e:
        return {"error": str(e), "folders": folders}


def indexers(query: dict[str, str]) -> list[dict]:
    """?refresh=1 asks the sources now, for an indexer just added there; ?all=1 includes the ones switched off."""
    if query.get("refresh"):
        search.forget_indexers()
    return search.indexers(include_off=bool(query.get("all")))


def draft(body: dict):
    """The plugin or source a Settings card shows, with its unsaved values."""
    if isinstance(body.get("source"), dict):
        src = app.settings.draft_source(body["source"])
        return plugins.registry()["indexer"][src["type"]](src)
    kind, _, name = str(body.get("plugin", "")).partition(".")
    cls = plugins.registry().get(kind, {}).get(name)
    if not cls:
        raise ValueError(f"no plugin {body.get('plugin')}")
    return cls(app.settings.draft_plugin(kind, name, body.get("values") or {}))


def test(body: dict) -> dict:
    """Settings' "Test": asks the service with the values in the card, saved or not. "auto": the status badges ask, not
    a person, so a known problem is the answer (a refused login isn't tried again)."""
    p = draft(body)
    if body.get("auto") and (known := p.problem()):
        raise ValueError(known)
    try:
        return {"text": p.test()}
    except ValueError:
        raise
    except urllib.error.HTTPError as e:
        raise ValueError(f"{p.label} answered {e.code} {e.reason}") from e
    except urllib.error.URLError as e:
        raise ValueError(
            f"{p.label} can't be reached: {getattr(e.reason, 'strerror', None) or e.reason}"
        ) from e
    except Exception as e:
        raise ValueError(f"{p.label}: {e}") from e


def suggestions(body: dict) -> list:
    """Values to offer for an option, like the models an LLM provider has; [] when it can't be asked."""
    p = draft(body)
    try:
        return p.suggestions(str(body.get("option", "")))
    except Exception:
        return []


def open_in_library(job_id: int) -> dict:
    """The job's title in the media server's web app, for "Open in Jellyfin"."""
    m = app.jobs.get(job_id)["match"] or {}
    server = plugins.mediaserver()
    if not m.get("id"):
        raise ValueError("no title picked for this download yet")
    url = server.link(m["kind"], m["id"])
    if not url:
        raise ValueError(
            f"{server.label} doesn't know {m.get('title')} yet: its library scan may still be running"
        )
    return {"url": url}


def test_webhook(body: dict) -> dict:
    app.notifier.test(body.get("url"))
    return {}


GET = {
    "/api/jobs": lambda q: app.jobs.all(),
    "/api/version": lambda q: {"version": VERSION},
    "/api/settings": lambda q: app.settings.public(),
    "/api/indexers": indexers,
    "/api/suggest": lambda q: search.suggest(q.get("q", "").strip()),
    "/api/filters": lambda q: [f.definition() for f in plugins.active("filter")] + custom_filters(),
    "/api/jobs/open": lambda q: open_in_library(int(q.get("id", 0))),
    "/api/client": lambda q: {"problem": plugins.client().problem()},
    "/api/client/seeding": lambda q: plugins.client().seed_limits(),
    "/api/plugins": lambda q: plugins.catalog(),
    "/api/settings/folders": lambda q: library.folders(q.get("downloads", ""), q.get("library", "")),
    "/api/torrents": lambda q: [
        {"hash": t.hash, "name": t.name, "size": t.size, "progress": t.progress}
        for t in plugins.client().untracked()
    ],
}
POST = {
    "/api/jobs": add_job,
    "/api/torrents/import": lambda body: {"id": app.actions.import_torrent(str(body.get("hash", "")))},
    "/api/settings": lambda body: app.settings.save(body),
    "/api/settings/test-webhook": test_webhook,
    "/api/settings/test": test,
    "/api/settings/suggestions": suggestions,
    "/api/settings/layout": layout,
}
JOB_ACTIONS = {
    "confirm": lambda job_id, body: app.actions.confirm(job_id),
    "cancel": lambda job_id, body: app.actions.cancel(job_id),
    "remove": lambda job_id, body: app.actions.remove(job_id),
    "unlink": lambda job_id, body: app.actions.unlink(job_id),
    "match": lambda job_id, body: app.actions.rematch(job_id, body),
}
