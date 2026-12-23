"""The data plugins exchange: what was searched, what an indexer found, what the download client reports."""

import re
from dataclasses import asdict, dataclass, field
from typing import Any

EP_TOKEN = re.compile(r"\b(?:s(\d{1,2})(?:\s*e(\d{1,3}))?|season\s*(\d{1,2})|(\d{1,2})x(\d{2}))\b", re.I)


@dataclass(frozen=True)
class Wanted:
    """Season/episode asked for in the search box: "mentalist s6", "s06e03", "season 6", "6x03"."""

    season: int
    episode: int | None = None

    @classmethod
    def parse(cls, text: str) -> "Wanted | None":
        m = EP_TOKEN.search(text)
        return cls(int(m[1] or m[3] or m[4]), int(e) if (e := m[2] or m[5]) else None) if m else None

    @property
    def tag(self) -> str:
        return f"S{self.season:02d}" + (f"E{self.episode:02d}" if self.episode is not None else "")

    @property
    def label(self) -> str:
        return f"season {self.season}" if self.episode is None else self.tag

    def covers(self, seasons: list[int], episodes: list[int]) -> bool:
        """Results without a season (movies, oddly named) stay; season packs count for every episode of their season."""
        if not seasons:
            return True
        if self.season not in seasons:
            return False
        return self.episode is None or not episodes or len(seasons) > 1 or self.episode in episodes


@dataclass(frozen=True)
class Query:
    text: str  # as typed
    title: str = ""  # without the season/episode, for matching names; "" ranks by health alone

    @classmethod
    def parse(cls, text: str) -> "Query":
        return cls(text, " ".join(EP_TOKEN.sub(" ", text).split()))

    @property
    def wanted(self) -> Wanted | None:
        return Wanted.parse(self.text)

    @property
    def padded(self) -> str:
        """Indexers match the scene form only: "xy s9" -> "xy S09", "season 9" -> "S09", "9x02" -> "S09E02"."""
        return EP_TOKEN.sub(lambda m: Wanted.parse(m[0]).tag, self.text)


@dataclass
class Release:
    title: str
    url: str
    size: int = 0
    seeders: int = 0
    leechers: int = 0
    indexer: str | None = None
    date: str | None = None
    info: str | None = None
    hash: str = ""
    categories: list[str] = field(default_factory=list)  # the indexer's, by name where known: "TV/Anime"
    meta: dict[str, Any] = field(default_factory=dict)  # filled by recognizers, read by scorers and filters
    score: float = 0
    fits: bool = True  # covers the season/episode asked for
    via: str = ""  # the "source:indexer" id it came from, for the indexer filter

    @property
    def key(self) -> str:
        return self.hash or f"{self.title.lower()}{self.size}"

    def to_json(self) -> dict:
        return {**asdict(self), "key": self.key}


@dataclass(frozen=True)
class Torrent:
    hash: str
    job: int | None
    state: str  # metadata | downloading | stalled | done | stopped | error; stopped is done and no longer seeding
    progress: float
    speed: int | None
    eta: int | None
    save_path: str
    label: str = ""  # the client's own name for the state, for messages
    name: str = ""
    size: int | None = None
