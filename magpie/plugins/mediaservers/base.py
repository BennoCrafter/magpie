from magpie.plugins.core import Plugin


class MediaServer(Plugin):
    """The media server showing the library (Jellyfin...). One is in use, chosen in Settings; magpie tells it which
    files it added, so they show up right away instead of at its next library scan."""

    kind = "mediaserver"
    section = "downloads"
    connection = True

    def updated(self, paths: list[str], added: bool = True) -> None:
        """paths: relative to the library folder. added: False when they were deleted."""
        raise NotImplementedError

    def link(self, kind: str, tmdb_id: int) -> str | None:
        """The page of this TMDB title in the server's web app, or None while it doesn't have it."""
        return None
