from magpie.models import Release
from magpie.plugins.core import Plugin

# the standard Newznab/Torznab categories, for feeds that send only the number
CATEGORIES = {
    "2000": "Movies", "2010": "Movies/Foreign", "2020": "Movies/Other", "2030": "Movies/SD", "2040": "Movies/HD",
    "2045": "Movies/UHD", "2050": "Movies/BluRay", "2060": "Movies/3D", "2070": "Movies/DVD",
    "2080": "Movies/WEB-DL", "5000": "TV", "5010": "TV/WEB-DL", "5020": "TV/Foreign", "5030": "TV/SD",
    "5040": "TV/HD", "5045": "TV/UHD", "5050": "TV/Other", "5060": "TV/Sport", "5070": "TV/Anime",
    "5080": "TV/Documentary",
}  # fmt: skip


def default_languages(code: str | None) -> list[str]:
    """Title languages to search an indexer in, from the language it says it's in: "de-DE" -> German and English."""
    lang = (code or "en")[:2].lower()
    return ["en"] if lang == "en" else [lang, "en"]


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
        self.languages = source.get("languages", {})  # str(indexer id) -> title languages, set in Settings

    def indexers(self) -> list[dict]:
        """[{"id": int, "name": str, "language"?: "de-DE"}] behind this source; each one is searched on its own. A
        source that is a single indexer returns one entry."""
        raise NotImplementedError

    def search(self, query: str, indexer_id: int) -> list[Release]:
        raise NotImplementedError

    def url_for_client(self, url: str) -> str:
        """A release url as the download client can reach it."""
        return url
