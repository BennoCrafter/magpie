"""Messages about jobs, through a Discord webhook or a pigeon server (Settings → Connections → Discord)."""

from magpie import plugins
from magpie.jobs import cards
from magpie.plugins.services import discord, pigeon
from magpie.store.jobs import JobStore
from magpie.store.settings import Settings


class Notifier:
    def __init__(self, jobs: JobStore, settings: Settings) -> None:
        self.jobs, self.settings = jobs, settings

    def notify(self, j: dict, event: str, card: discord.Card, once: bool = True) -> None:
        s = self.settings.get()
        if not s["notify"].get(event) or (once and event in (j["notified"] or [])):
            return
        if once:
            self.jobs.update(j["id"], notified=(j["notified"] or []) + [event])
        card.buttons = cards.buttons(event, j["id"], s["public_url"], plugins.mediaserver().label)
        try:
            self.send(s["discord_webhook"], card, s)
        except Exception as e:
            print("discord:", e)

    def test(self, url: str | None) -> None:
        """Sends every design with a made-up download, so you see what each event looks like"""
        s = self.settings.get()
        url = str(url or s["discord_webhook"]).strip()
        if not (discord.is_webhook(url) or pigeon.is_url(url)):
            raise ValueError("Enter a Discord webhook or pigeon URL first")
        library = plugins.mediaserver().label
        for event, card in cards.samples():
            card.buttons = cards.buttons(event, None, s["public_url"], library)
            try:
                self.send(url, card, s)
            except Exception as e:
                raise ValueError(f"Sending failed: {e}") from e

    @staticmethod
    def send(url: str, card: discord.Card, s: dict) -> None:
        """The Notification URL is a Discord webhook, or else pigeon's address"""
        if not url:
            return
        if discord.is_webhook(url):
            discord.send(url, card)
        else:
            pigeon.send(url, card, f"{s['public_url']}/icon.png" if s["public_url"] else None)
