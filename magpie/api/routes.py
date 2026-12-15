"""What each API path does. Handlers get the query (GET) or the JSON body (POST) and return JSON."""

import os

from magpie import app, plugins
from magpie.plugins import search
from magpie.plugins.filters.builtin import custom as custom_filters
from magpie.plugins.services import library

VERSION = os.environ.get("MAGPIE_VERSION", "dev")  # the release tag, set by the image build


def add_job(body: dict) -> dict:
    return {
        "id": app.worker.add(body.get("title", ""), body.get("url"), body.get("size"), body.get("indexer"))
    }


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
    """Settings' "Test": asks the service with the values in the card, saved or not."""
    p = draft(body)
    try:
        return {"text": p.test()}
    except ValueError:
        raise
    except Exception as e:
        raise ValueError(f"{p.label}: {e}") from e


def suggestions(body: dict) -> list[str]:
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
    app.worker.test_webhook(body.get("url"))
    return {}


GET = {
    "/api/jobs": lambda q: app.jobs.all(),
    "/api/version": lambda q: {"version": VERSION},
    "/api/settings": lambda q: app.settings.public(),
    "/api/indexers": indexers,
    "/api/suggest": lambda q: search.suggest(q.get("q", "").strip()),
    "/api/filters": lambda q: [f.definition() for f in plugins.active("filter")] + custom_filters(),
    "/api/jobs/open": lambda q: open_in_library(int(q.get("id", 0))),
    "/api/plugins": lambda q: plugins.catalog(),
    "/api/settings/folders": lambda q: library.folders(q.get("downloads", ""), q.get("library", "")),
}
POST = {
    "/api/jobs": add_job,
    "/api/settings": lambda body: app.settings.save(body),
    "/api/settings/test-webhook": test_webhook,
    "/api/settings/test": test,
    "/api/settings/suggestions": suggestions,
}
JOB_ACTIONS = {
    "confirm": lambda job_id, body: app.worker.confirm(job_id),
    "cancel": lambda job_id, body: app.worker.cancel(job_id),
    "remove": lambda job_id, body: app.worker.remove(job_id),
    "unlink": lambda job_id, body: app.worker.unlink(job_id),
    "match": lambda job_id, body: app.worker.rematch(job_id, body),
}
