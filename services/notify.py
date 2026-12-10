"""Outbound pings: Discord messages and Jellyfin "these paths changed"."""

import os

from services.http import request

JELLYFIN_URL, JELLYFIN_KEY = (
    os.environ.get("JELLYFIN_URL", "http://localhost:8096"),
    os.environ.get("JELLYFIN_KEY", ""),
)
DISCORD_PREFIXES = ("https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/")


def jellyfin_updated(paths: list[str]) -> None:
    """Tell Jellyfin which paths changed instead of waiting for its scheduled scan."""
    if JELLYFIN_KEY and paths:
        request(
            f"{JELLYFIN_URL}/Library/Media/Updated",
            {"Updates": [{"Path": p, "UpdateType": "Created"} for p in paths]},
            headers={
                "Authorization": f'MediaBrowser Token="{JELLYFIN_KEY}"',  # newer Jellyfin rejects X-Emby-Token
                "Content-Type": "application/json",
            },
        )


def discord(webhook: str, text: str) -> None:
    if webhook:
        request(webhook, {"content": text[:1900]}, headers={"Content-Type": "application/json"})
