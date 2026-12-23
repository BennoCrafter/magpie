"""Checks what Settings sends, and brings it into the form settings.json keeps."""

import re

from magpie import plugins
from magpie.plugins.services.library import subfolder


def choices(value: object) -> list[str]:
    """A filter's default choices; before several could be picked it was one string, "" for "Any"."""
    return [str(v) for v in (value if isinstance(value, list) else [value]) if v]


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
