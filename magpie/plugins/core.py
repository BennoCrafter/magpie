"""What every plugin shares: options, the registry, and lookups. Each kind's base class sits in its own package
(indexers/base.py, clients/base.py...). How to add a plugin: .claude/skills/extend-magpie/SKILL.md"""

import importlib
import os
from dataclasses import dataclass
from typing import Any, ClassVar

from magpie import app


@dataclass(frozen=True)
class Option:
    """A setting of a plugin. Its type is the default's: bool, int, float, str, list[str] or dict[str, list[str]].
    The label and hint are what Settings shows; write the hint for someone who doesn't know the internals."""

    key: str
    label: str
    default: Any
    hint: str = ""  # the first sentence always shows, the rest behind an info button
    env: (
        str | tuple[str, ...]
    ) = ()  # the first-run value comes from the first of these environment variables set
    secret: bool = False  # never sent to the browser
    min: float | None = None
    max: float | None = None
    suggest: bool = (
        False  # the plugin's suggestions(key) lists values to pick from; any other value is allowed too
    )
    choices: tuple[tuple[str, str], ...] = ()  # (value, label): a fixed choice instead of free text
    more: bool = False  # rarely needed: shown under "More options"

    def initial(self) -> Any:
        names = (self.env,) if isinstance(self.env, str) else self.env
        raw = next((os.environ[n] for n in names if n in os.environ), None)
        return self.default if raw is None else self.clean(raw)

    def clean(self, value: Any) -> Any:
        d = self.default
        if isinstance(d, bool):
            return value is True or str(value).lower() in ("true", "1", "yes", "on")
        if isinstance(d, int | float):
            try:
                n = float(value)
            except (TypeError, ValueError):
                raise ValueError(f"{self.label} must be a number") from None
            n = max(n, self.min) if self.min is not None else n
            n = min(n, self.max) if self.max is not None else n
            return int(n) if isinstance(d, int) else n
        if isinstance(d, list):
            items = value if isinstance(value, list) else str(value).replace("\n", ",").split(",")
            return [s for s in (str(i).strip() for i in items) if s]
        if isinstance(d, dict):
            if not isinstance(value, dict):
                raise ValueError(f"{self.label} must be an object of lists")
            return {
                str(k).strip(): Option(self.key, self.label, []).clean(v)
                for k, v in value.items()
                if str(k).strip()
            }
        return str(value).strip()


class Plugin:
    kind: ClassVar[str] = ""
    name: ClassVar[str] = ""  # unique within its kind, the key in settings
    label: ClassVar[str] = ""
    description: ClassVar[str] = (
        ""  # what it does; the first sentence always shows, the rest behind an info button
    )
    options: ClassVar[tuple[Option, ...]] = ()
    switchable: ClassVar[bool] = False  # can be turned off in Settings
    section: ClassVar[str] = ""  # where Settings shows it: search, downloads, matching, notifications
    connection: ClassVar[bool] = (
        False  # talks to another service: edits wait for Save, and it has a Test button
    )

    def __init__(self, config: dict | None = None) -> None:
        self._config = (
            config  # values to use instead of the saved settings: a source's own, or a draft to test
        )

    def opt(self, key: str) -> Any:
        if self._config is None:
            return app.settings.plugin(self.kind, self.name)[key]
        if key in self._config:
            return self._config[key]
        return next(o.initial() for o in self.options if o.key == key)

    def suggestions(self, key: str) -> list[str] | list[tuple[str, str]]:
        """Values to offer for an option with suggest=True, or (value, label) pairs. A list option shows them as
        checkboxes."""
        return []

    def problem(self) -> str:
        """Known trouble that asking again would only make worse, like a refused login; "" when there is none."""
        return ""

    def test(self) -> str:
        """Ask the service with the current options; a sentence about what answered, or raise with what's wrong."""
        raise ValueError("nothing to test")


SELECTABLE = (
    "client",
    "mediaserver",
)  # kinds where exactly one plugin is in use; indexers are a list of sources
BUILTINS = (
    "magpie.plugins.indexers.prowlarr",
    "magpie.plugins.clients.qbittorrent",
    "magpie.plugins.clients.demo",
    "magpie.plugins.services.tmdb",
    "magpie.plugins.services.llm",
    "magpie.plugins.mediaservers.jellyfin",
    "magpie.plugins.services.library",
    "magpie.plugins.search",
    "magpie.plugins.recognizers.guessit",
    "magpie.plugins.recognizers.languages",
    "magpie.plugins.scorers.health",
    "magpie.plugins.scorers.text",
    "magpie.plugins.scorers.title",
    "magpie.plugins.scorers.scope",
    "magpie.plugins.scorers.source",
    "magpie.plugins.indexers.torznab",
    "magpie.plugins.filters.builtin",
)
_registry: dict[str, dict[str, type[Plugin]]] = {}
_instances: dict[type, Plugin] = {}


def register(cls: type[Plugin]) -> type[Plugin]:
    _registry.setdefault(cls.kind, {})[cls.name] = cls
    return cls


def registry() -> dict[str, dict[str, type[Plugin]]]:
    """{kind: {name: class}}. Built-ins load on first use: at import time some of them would still be half-imported."""
    for module in BUILTINS:
        importlib.import_module(module)
    return _registry


def get(kind: str, name: str) -> Any:
    cls = registry()[kind][name]
    if cls not in _instances:
        _instances[cls] = cls()
    return _instances[cls]


def active(kind: str) -> list[Any]:
    """The plugins of a kind that are on, in registration order."""
    return [get(kind, n) for n in registry().get(kind, {}) if app.settings.plugin(kind, n)["enabled"]]


def sources(all_: bool = False) -> list[Any]:
    """The indexer sources from Settings, each an instance of its type with its own options; only the ones that are
    on unless all_."""
    out = []
    for src in app.settings.get()["sources"]:
        cls = registry()["indexer"].get(src["type"])
        if cls and (all_ or src["enabled"]):
            out.append(cls(src))
    return out


def url_for_client(url: str) -> str:
    """A release link as the download client can reach it: the first source that knows the link rewrites it."""
    for s in sources(all_=True):
        if (rewritten := s.url_for_client(url)) != url:
            return rewritten
    return url


def client() -> Any:
    return get("client", app.settings.get()["use"]["client"])


def mediaserver() -> Any:
    return get("mediaserver", app.settings.get()["use"]["mediaserver"])


def catalog() -> list[dict]:
    """Every plugin with its options, for Settings."""
    return [
        {
            "kind": kind,
            "name": name,
            "label": cls.label or name,
            "description": cls.description,
            "switchable": cls.switchable,
            "section": cls.section,
            "connection": cls.connection,
            "options": [
                {
                    "key": o.key,
                    "label": o.label,
                    "default": o.default,
                    "hint": o.hint,
                    "secret": o.secret,
                    "min": o.min,
                    "max": o.max,
                    "suggest": o.suggest,
                    "choices": o.choices,
                    "more": o.more,
                }
                for o in cls.options
            ],
        }
        for kind, group in registry().items()
        for name, cls in group.items()
    ]
