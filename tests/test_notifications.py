from magpie.jobs import cards
from magpie.jobs.notifier import Notifier
from magpie.plugins.services import discord, pigeon

# the real ones: conftest fakes both for every test
discord_send, pigeon_send = discord.send, pigeon.send


def test_card_layout():
    card = cards.added(cards.SAMPLE, "S01E04")
    card.buttons = cards.buttons("added", 7, "http://magpie.lan", "Jellyfin")
    msg = discord.message(card)
    assert msg["flags"] == discord.COMPONENTS_V2
    container = msg["components"][0]
    assert container["accent_color"] == cards.COLORS["added"]
    section, divider, row = container["components"]
    assert section["accessory"]["media"]["url"].endswith("/k0etSQUWt4Vzoz40OhvzWjm68lC.jpg")
    assert section["components"][0]["content"] == "## Dexter: Resurrection (2025) S01"
    assert [b["url"] for b in row["components"]] == [
        "http://magpie.lan/api/jobs/go?id=7",
        "http://magpie.lan/#job-7",
    ]


def test_no_poster_no_buttons():
    msg = discord.message(
        cards.failed({"title": "Some.Release", "match": None}, "Could not add", "dead link")
    )
    parts = msg["components"][0]["components"]
    assert parts[0]["content"].startswith("## ❌ Could not add\n")  # other events lead with what happened
    assert [p["type"] for p in parts] == [10, 10]  # just text: no section, divider or buttons
    assert cards.buttons("failed", 1, "", "Jellyfin") == []


def test_discord_and_pigeon_requests(monkeypatch):
    calls = []
    record = lambda url, data, headers=None: calls.append((url, data))  # noqa: E731
    monkeypatch.setattr(discord, "request", record)
    monkeypatch.setattr(pigeon, "request", record)
    card = cards.review(cards.SAMPLE)
    discord_send("https://discord.com/api/webhooks/1/abc", card)
    pigeon_send("http://pigeon-notify:8080/", card, "http://magpie.lan/icon.png")
    (hook_url, hook_body), (pigeon_url, pigeon_body) = calls
    assert hook_url == "https://discord.com/api/webhooks/1/abc?with_components=true"
    assert "avatar_url" not in hook_body
    assert pigeon_url == "http://pigeon-notify:8080/notify"
    assert pigeon_body["id_name"] == "magpie" and pigeon_body["avatar_url"] == "http://magpie.lan/icon.png"
    assert pigeon_body["content"] == hook_body


def test_notification_url_picks_the_service(monkeypatch):
    used = []
    monkeypatch.setattr(discord, "send", lambda url, card: used.append("discord"))
    monkeypatch.setattr(
        pigeon, "send", lambda url, card, avatar_url=None: used.append(("pigeon", avatar_url))
    )
    card = cards.review(cards.SAMPLE)
    settings = {"public_url": "http://magpie.lan"}
    for url in ["https://discord.com/api/webhooks/1/abc", "http://pigeon-notify:8080", ""]:
        Notifier.send(url, card, settings)
    assert used == ["discord", ("pigeon", "http://magpie.lan/icon.png")]  # empty: nothing sent


def test_samples_cover_every_event():
    assert [event for event, _ in cards.samples()] == list(cards.COLORS)
