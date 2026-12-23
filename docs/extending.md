# Writing your own plugin

Most indexers need no code: **Search → Indexers → Add indexer** has Jackett and NZBHydra2 ready, and **Other Torznab feed** covers
every tracker with a Torznab feed. Write a plugin when a site has its own API, or to rank, filter or read
releases your way.

Everything swappable lives in `magpie/plugins/`. Each kind has a folder with its base class in `base.py` next to the
built-ins. A class decorated with `@register` shows up in Settings with a field for each of its options, and magpie
validates and saves them for you. No UI code.

| Kind | Base class | Built-ins | You write |
| --- | --- | --- | --- |
| indexer | `IndexerBackend` | `indexers/prowlarr.py`, `torznab.py` | `indexers()`, `search(query, indexer_id)`; each source in Settings is one instance |
| download client | `DownloadClient` | `clients/qbittorrent.py`, `demo.py` | `add`, `torrents`, `files`, `delete`, `local_dir` |
| media server | `MediaServer` | `mediaservers/jellyfin.py` | `updated(paths, added)`: tell it about new or deleted files |
| recognizer | `Recognizer` | `recognizers/guessit.py`, `languages.py` | `recognize(title)`: fields for `Release.meta` |
| scorer | `Scorer` | `scorers/health.py`, `source.py`... | `score(release, query)`: points for Best match |
| filter | `Filter` | `filters/builtin.py` | `field` (a `Release.meta` key) and `choices()` |
| service | `Service` | `services/tmdb.py`, `llm.py`, `library.py`... | only `options`; its client code sits in the same file |

## Steps

1. Add a file to the kind's folder, and its module path to `BUILTINS` in `magpie/plugins/core.py`.
2. Give the class a `name` (unique in its kind, the settings key), a `label`, a `description` (one or two sentences
   for someone who doesn't know the internals) and `options`. An option's type is its default's: bool, int, float,
   str, list of str, or dict of lists. Useful flags:
   - `hint="..."`: what it does, when to change it, an example. The first sentence always shows, so keep it short; the
     rest opens from an info button (the `description` works the same way)
   - `env="NAME"`: the first-run value comes from that environment variable
   - `secret=True`: keys and passwords, never sent to the browser
   - `min=`/`max=`: clamp numbers; `choices=((value, label), ...)`: a dropdown
   - `suggest=True`: offer the values of the plugin's `suggestions(key)` (see the LLM's model list), or `(value, label)` pairs; a list option shows them as switches (see Jellyfin's tasks)
   - `more=True`: rarely needed, shown under "More options"
3. Read options with `self.opt("key")` when you need them, never at import, so changes in Settings apply at once.
4. Something that talks to another service sets `connection = True` (its card gets Save/Discard and a Test button)
   and implements `test()`, returning a sentence about what answered (raise with what's wrong otherwise).
5. Map the other service's data onto magpie's shapes in `magpie/models.py` (`Release`, `Torrent` with state
   metadata | downloading | stalled | done | stopped | error) inside your plugin; the rest of magpie stays unaware of it.
6. Test it with pytest: `tests/conftest.py` gives every test a fresh magpie in a temp folder. Replace the method that
   talks to the network with `monkeypatch` (as `tests/test_jobs.py` does with qBittorrent). Run
   `venv/bin/python -m pytest -q` and `ruff check . && ruff format .`.

## Example: an indexer for a site with a JSON API

`magpie/plugins/indexers/mysite.py`, plus `"magpie.plugins.indexers.mysite"` in `BUILTINS`:

```python
import urllib.parse

from magpie.models import Release
from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.indexers.base import IndexerBackend


@register
class MySite(IndexerBackend):
    name = "mysite"
    label = "MySite"
    description = "Searches mysite.example directly."
    options = (Option("key", "API key", "", "From your profile page on mysite.", secret=True),)

    def indexers(self) -> list[dict]:
        return [{"id": 0, "name": self.title}]

    def search(self, query: str, indexer_id: int) -> list[Release]:
        params = urllib.parse.urlencode({"q": query, "key": self.opt("key")})
        rows = request(f"https://mysite.example/api/search?{params}")
        return [Release(r["name"], r["magnet"], size=r["bytes"], seeders=r["seeds"]) for r in rows]

    def test(self) -> str:
        return f"MySite answered with {len(self.search('test', 0))} results"
```

After a restart it's in **Search → Indexers → Add indexer**.

With Claude Code in this repository, "add an indexer for mysite" is enough: the `extend-magpie` skill points it here.
