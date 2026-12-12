"""
Discord messages as cards in Discord's layout components (components v2), posted to a Discord webhook.
pigeon.py sends the same cards through a pigeon server instead.
"""

from dataclasses import dataclass, field

from magpie.net import request

PREFIXES = ("https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/")
COMPONENTS_V2 = 1 << 15  # message flag: the message is made of layout components only
POSTER = "https://image.tmdb.org/t/p/w342"


@dataclass
class Card:
    color: int  # the container's accent stripe
    status: str  # what happened, like "🔎 Needs review", as the headline; empty: the title is the headline
    title: str
    lines: list[str] = field(default_factory=list)  # Discord markdown, one per line
    poster: str | None = None  # TMDB poster path like /k0et....jpg
    buttons: list[tuple[str, str, str]] = field(default_factory=list)  # (emoji, label, url)


def is_webhook(url: str) -> bool:
    return url.startswith(PREFIXES)


def message(card: Card) -> dict:
    head = f"## {card.status}\n**{card.title}**" if card.status else f"## {card.title}"
    text: list[dict] = [{"type": 10, "content": head}]
    if card.lines:
        text.append({"type": 10, "content": "\n".join(card.lines)})
    body = text
    if card.poster:  # a section shows the poster as a thumbnail next to the text
        thumb = {"type": 11, "media": {"url": POSTER + card.poster}, "description": card.title}
        body = [{"type": 9, "components": text, "accessory": thumb}]
    if card.buttons:
        row = [
            {"type": 2, "style": 5, "label": label, "emoji": {"name": emoji}, "url": url}
            for emoji, label, url in card.buttons
        ]
        body = [*body, {"type": 14, "divider": True, "spacing": 1}, {"type": 1, "components": row}]
    return {
        "flags": COMPONENTS_V2,
        "components": [{"type": 17, "accent_color": card.color, "components": body}],
    }


def send(webhook: str, card: Card) -> None:
    # without with_components Discord drops the components and refuses the then empty message
    url = webhook + ("&" if "?" in webhook else "?") + "with_components=true"
    request(url, message(card), headers={"Content-Type": "application/json"})
