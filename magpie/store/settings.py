"""Settings in data/settings.json, including the login and each plugin's options."""

import hashlib
import json
import re
import secrets
from pathlib import Path

from magpie import plugins
from magpie.plugins.services import discord, pigeon
from magpie.plugins.services.library import subfolder

POLICIES = ("confident", "always", "never")
EVENTS = ("review", "stalled", "failed", "added")
DEFAULTS = {
    "link_policy": "confident",
    "discord_webhook": "",
    "notify": {"review": True, "stalled": True, "failed": True, "added": True},
    "stalled_hours": 6,
    "cleanup": True,  # delete the download once the client stops seeding it; the library copy stays
    # filters of your own: {name, words, hide}; hide: releases with one of the words go, else only those stay
    "custom_filters": [],
    # library folders by release: {field: category | indexer, value, path}; the first that fits wins
    "path_rules": [],
    "indexer_minutes": 10,  # how long the list of indexers is kept before asking again
    "public_url": "",
    "filters": {},  # default choice per filter
    "username": "",
    "password": "",
    "use": {"client": "qbittorrent", "mediaserver": "jellyfin"},
    # indexer sources, all searched together: {id, type, name, enabled, options, disabled: [indexer ids], languages}
    "sources": [
        {
            "id": "prowlarr",
            "type": "prowlarr",
            "name": "Prowlarr",
            "enabled": True,
            "options": {},
            "disabled": [],
            "languages": {},
        }
    ],
    "plugins": {},  # "kind.name": {"enabled": bool, option: value}, only what differs from the defaults
}


def hash_password(password: str, salt: str) -> str:
    return hashlib.scrypt(password.encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()


class Settings:
    def __init__(self, file: Path) -> None:
        self.file = file
        self._read: tuple[float, dict] = (0, {})

    def get(self) -> dict:
        try:
            mtime = self.file.stat().st_mtime
            if mtime != self._read[0]:  # plugin options are read per release while ranking; skip re-parsing
                self._read = (mtime, json.loads(self.file.read_text()))
            s = self._read[1]
        except (FileNotFoundError, ValueError):
            s = {}
        return {
            **DEFAULTS,
            **s,
            "notify": {**DEFAULTS["notify"], **s.get("notify", {})},
            "filters": {**{name: "" for name in plugins.registry()["filter"]}, **s.get("filters", {})},
            "use": {**DEFAULTS["use"], **{k: v for k, v in s.get("use", {}).items() if k in DEFAULTS["use"]}},
        }

    def plugin(self, kind: str, name: str, stored: dict | None = None) -> dict:
        """Saved values over the option defaults (the environment, on first run)."""
        if stored is None:
            stored = self.get()["plugins"].get(f"{kind}.{name}", {})
        options = plugins.registry()[kind][name].options
        return {
            "enabled": stored.get("enabled", True),
            **{o.key: stored[o.key] if o.key in stored else o.initial() for o in options},
        }

    def public(self) -> dict:
        """What the browser may see: no password hash, no secrets."""
        s = self.get()
        shown = {}
        for kind, group in plugins.registry().items():
            for name, cls in group.items():
                config = self.plugin(kind, name, s["plugins"].get(f"{kind}.{name}", {}))
                hidden = {o.key for o in cls.options if o.secret}
                shown[f"{kind}.{name}"] = {k: ("" if k in hidden else v) for k, v in config.items()}
                shown[f"{kind}.{name}"]["secrets_set"] = sorted(k for k in hidden if config[k])
        sources = []
        for src in s["sources"]:
            cls = plugins.registry()["indexer"].get(src["type"])
            options = (
                {o.key: src["options"].get(o.key, o.initial()) for o in cls.options}
                if cls
                else src["options"]
            )
            hidden = {o.key for o in cls.options if o.secret} if cls else set()
            shown_options = {k: ("" if k in hidden else v) for k, v in options.items()}
            sources.append(
                {**src, "options": shown_options, "secrets_set": sorted(k for k in hidden if options.get(k))}
            )
        labels = {kind: plugins.get(kind, s["use"][kind]).label for kind in plugins.SELECTABLE}
        return {
            **s,
            "password": "",
            "auth": self.auth_enabled(),
            "plugins": shown,
            "sources": sources,
            "labels": labels,
        }

    def draft_plugin(self, kind: str, name: str, values: dict) -> dict:
        """A plugin's options with unsaved values from Settings, to test or ask for suggestions before saving."""
        cls = plugins.registry()[kind][name]
        before = self.get()["plugins"].get(f"{kind}.{name}", {})
        return self.plugin(kind, name, clean_options(cls, values, before))

    def draft_source(self, source: dict) -> dict:
        before = next((s for s in self.get()["sources"] if s["id"] == source.get("id")), None)
        return clean_source(source, before)

    def auth_enabled(self) -> bool:
        s = self.get()
        return bool(s["username"] and s["password"])

    def check_login(self, username: str, password: str) -> bool:
        s = self.get()
        if not (s["username"] and s["password"]):
            return True
        salt, digest = s["password"].split("$", 1)
        return secrets.compare_digest(username, s["username"]) and secrets.compare_digest(
            hash_password(password, salt), digest
        )

    def save(self, body: dict) -> dict:
        old = self.get()
        policy = body.get("link_policy", old["link_policy"])
        if policy not in POLICIES:
            raise ValueError("link policy must be one of " + ", ".join(POLICIES))
        try:
            hours = min(max(float(body.get("stalled_hours", old["stalled_hours"])), 0.5), 24 * 14)
        except (TypeError, ValueError):
            raise ValueError("Stalled after must be a number of hours") from None
        try:
            indexer_minutes = min(max(float(body.get("indexer_minutes", old["indexer_minutes"])), 0), 24 * 60)
        except (TypeError, ValueError):
            raise ValueError("Refresh indexers must be a number of minutes") from None
        hook = str(body.get("discord_webhook", old["discord_webhook"])).strip()
        if hook and not (discord.is_webhook(hook) or pigeon.is_url(hook)):
            raise ValueError(
                "Notification URL must be a Discord webhook or a pigeon address starting with http(s)://"
            )
        use = {**old["use"], **(body.get("use") or {})}
        for kind in plugins.SELECTABLE:
            if use[kind] not in plugins.registry()[kind]:
                raise ValueError(f"no {kind} plugin named {use[kind]}")
        username = str(body.get("username", old["username"])).strip()
        password = old["password"]
        if body.get("password"):
            salt = secrets.token_hex(8)
            password = salt + "$" + hash_password(str(body["password"]), salt)
        if username and not password:
            raise ValueError("Set a password together with the username")
        s = {
            "link_policy": policy,
            "discord_webhook": hook,
            "stalled_hours": hours,
            "cleanup": bool(body.get("cleanup", old["cleanup"])),
            "custom_filters": clean_custom_filters(body.get("custom_filters", old["custom_filters"])),
            "path_rules": clean_path_rules(body.get("path_rules", old["path_rules"])),
            "indexer_minutes": indexer_minutes,
            "notify": {e: bool(body.get("notify", old["notify"]).get(e, old["notify"][e])) for e in EVENTS},
            "public_url": str(body.get("public_url", old["public_url"])).strip().rstrip("/"),
            "filters": {k: str(body.get("filters", old["filters"]).get(k, "")) for k in old["filters"]},
            "use": use,
            "sources": self._save_sources(body["sources"], old["sources"])
            if "sources" in body
            else old["sources"],
            "plugins": self._save_plugins(body.get("plugins") or {}, old["plugins"]),
            "username": username,
            "password": password if username else "",
        }
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(s, indent=2))
        tmp.replace(self.file)  # atomic, a crash never leaves half a file
        return self.public()

    def _save_plugins(self, body: dict, old: dict) -> dict:
        """Validated plugin settings; an empty secret keeps the stored one, {"reset": true} goes back to the defaults."""
        saved = dict(old)
        for ref, values in body.items():
            kind, _, name = ref.partition(".")
            cls = plugins.registry().get(kind, {}).get(name)
            if not cls or not isinstance(values, dict):
                raise ValueError(f"unknown plugin {ref}")
            before = old.get(ref, {})
            if values.get("reset"):
                saved.pop(ref, None)
                continue
            new = clean_options(cls, values, before)
            config = self.plugin(kind, name, new)
            if hasattr(cls, "check") and config != self.plugin(kind, name, before):
                plugins.get(kind, name).check(config)
            saved[ref] = new
        return saved

    def _save_sources(self, body: list, old: list) -> list:
        if not isinstance(body, list):
            raise ValueError("sources must be a list")
        before = {s["id"]: s for s in old}
        out = []
        for src in body:
            if not isinstance(src, dict):
                raise ValueError("a source must be an object")
            clean = clean_source(src, before.get(src.get("id")))
            if not clean["id"]:  # a new source: an id from its name
                base = re.sub(r"[^a-z0-9]+", "-", clean["name"].lower()).strip("-") or clean["type"]
                taken = set(before) | {o["id"] for o in out}
                clean["id"], n = base, 1
                while clean["id"] in taken:
                    n += 1
                    clean["id"] = f"{base}-{n}"
            if any(o["id"] == clean["id"] for o in out):
                raise ValueError(f"two sources share the id {clean['id']}")
            out.append(clean)
        return out


def clean_custom_filters(body: object) -> list[dict]:
    if not isinstance(body, list) or not all(isinstance(f, dict) for f in body):
        raise ValueError("custom filters must be a list")
    out = []
    for f in body:
        words = [w for w in (str(w).strip() for w in (f.get("words") or [])) if w]
        name = str(f.get("name") or "").strip() or ", ".join(words)
        if words:
            out.append({"name": name, "words": words, "hide": bool(f.get("hide", True))})
    return out


RULE_FIELDS = ("category", "indexer")


def clean_path_rules(body: object) -> list[dict]:
    if not isinstance(body, list) or not all(isinstance(r, dict) for r in body):
        raise ValueError("folder rules must be a list")
    out = []
    for r in body:
        if r.get("field") not in RULE_FIELDS:
            raise ValueError("a folder rule checks the category or the indexer")
        value = str(r.get("value") or "").strip()
        if value:
            out.append(
                {"field": r["field"], "value": value, "path": subfolder(str(r.get("path") or ""), value)}
            )
    return out


def clean_options(cls: type, values: dict, before: dict) -> dict:
    """Validated stored options of a plugin; an empty secret keeps the stored one, defaults stay unsaved so the
    environment keeps setting them."""
    new = {"enabled": bool(values.get("enabled", before.get("enabled", True))) or not cls.switchable}
    for o in cls.options:
        if o.key not in values or (o.secret and values[o.key] == ""):
            if o.key in before:
                new[o.key] = before[o.key]
            continue
        value = o.clean(values[o.key])
        if o.choices and value not in {c for c, _ in o.choices}:
            raise ValueError(f"{o.label}: pick one of the choices")
        if value != o.initial():
            new[o.key] = value
    return new


def clean_source(src: dict, before: dict | None) -> dict:
    """A validated indexer source; an empty secret keeps the stored one."""
    cls = plugins.registry()["indexer"].get(src.get("type"))
    if not cls:
        raise ValueError(f"unknown kind of indexer {src.get('type')}")
    prev = (before or {}).get("options", {})
    values = src.get("options") or {}
    options = {}
    for o in cls.options:
        if values.get(o.key) is None or (o.secret and values[o.key] == ""):
            if o.key in prev:
                options[o.key] = prev[o.key]
            continue
        options[o.key] = o.clean(values[o.key])
    try:
        disabled = sorted({int(i) for i in src.get("disabled") or []})
    except (TypeError, ValueError):
        raise ValueError("disabled indexers must be ids") from None
    languages = src.get("languages") or {}
    if not isinstance(languages, dict) or not all(isinstance(v, list) for v in languages.values()):
        raise ValueError("search languages must be lists per indexer")
    languages = {
        str(k): codes
        for k, v in languages.items()
        if (
            codes := [
                c
                for c in dict.fromkeys(str(c).lower() for c in v)
                if c == "original" or re.fullmatch("[a-z]{2}", c)
            ]
        )
    }
    return {
        "id": str(src.get("id") or "").strip(),
        "type": cls.name,
        "name": str(src.get("name") or "").strip() or cls.label,
        "enabled": bool(src.get("enabled", True)),
        "options": options,
        "disabled": disabled,
        "languages": languages,  # indexer id -> title languages to search in; missing: from the indexer's own
    }
