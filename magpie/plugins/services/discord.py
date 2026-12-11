"""Discord messages through a webhook."""

from magpie.net import request

PREFIXES = ("https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/")


def send(webhook: str, text: str) -> None:
    if webhook:
        request(webhook, {"content": text[:1900]}, headers={"Content-Type": "application/json"})
