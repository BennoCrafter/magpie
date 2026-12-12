"""
Notifications through pigeon (github.com/BennoCrafter/pigeon): it posts them in a Discord channel of
its own for magpie, so magpie needs no webhook. The messages are the same cards discord.py builds.
"""

from magpie.net import request
from magpie.plugins.services.discord import Card, message


def is_url(url: str) -> bool:
    """pigeon's address, like http://pigeon-notify:8080"""
    return url.startswith(("http://", "https://"))


def send(url: str, card: Card, avatar_url: str | None = None) -> None:
    """avatar_url: pigeon fetches it itself, so a local address works (Discord couldn't reach one)"""
    body = {"id_name": "magpie", "display_name": "magpie", "content": message(card)}
    if avatar_url:
        body["avatar_url"] = avatar_url
    request(url.rstrip("/") + "/notify", body, headers={"Content-Type": "application/json"})
