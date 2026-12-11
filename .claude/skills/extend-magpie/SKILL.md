---
name: extend-magpie
description: Add or change a magpie plugin - an indexer (a site's API, like Prowlarr or Torznab), a download client (like qBittorrent), a release recognizer, a "Best match" scorer, a result filter, or a settings group for a service. Use when asked to support another indexer or torrent client, rank or filter search results differently, read more from release names, or make a hardcoded value configurable.
---

# Extending magpie

Read `docs/extending.md` first and follow it: it is the guide the app shows under Settings → Extending, so it stays
the one source of truth. Then read the base class of the kind you're adding (`magpie/plugins/<kind>/base.py`) and
one built-in next to it, and write the plugin the same way.

Before finishing:
- the module path is in `BUILTINS` in `magpie/plugins/core.py`
- every option has a `hint` a non-developer understands; rarely needed ones have `more=True`
- a plugin that talks to a service has `connection = True` and a `test()`
- a pytest test in `tests/` covers it, with the network call monkeypatched
- `venv/bin/python -m pytest -q`, `ruff check .` and `ruff format .` pass
- if docs/extending.md no longer matches what you learned, fix the guide too
