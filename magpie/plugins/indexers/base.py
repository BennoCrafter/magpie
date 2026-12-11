from magpie.models import Release
from magpie.plugins.core import Plugin


class IndexerBackend(Plugin):
    """A kind of indexer source. Settings hold a list of sources; each is an instance with its own options, and all
    sources that are on are searched together."""

    kind = "indexer"
    section = "search"
    connection = True

    def __init__(self, source: dict) -> None:
        super().__init__(source["options"])
        self.id, self.title = source["id"], source["name"]
        self.disabled = set(source.get("disabled", []))  # ids of this source's indexers that are off

    def indexers(self) -> list[dict]:
        """[{"id": int, "name": str}] behind this source; each one is searched on its own. A source that is a single
        indexer returns one entry."""
        raise NotImplementedError

    def search(self, query: str, indexer_id: int) -> list[Release]:
        raise NotImplementedError

    def url_for_client(self, url: str) -> str:
        """A release url as the download client can reach it."""
        return url
