"""What each notification looks like: one Discord card per event, built from a job."""

from magpie.naming.identify import label
from magpie.plugins.services.discord import Card

COLORS = {"added": 0x57F287, "review": 0xF0B232, "stalled": 0x5865F2, "failed": 0xED4245}


def _size(n: int | None) -> str:
    if not n:
        return ""
    return f"{n / 1e9:.1f} GB" if n >= 1e9 else f"{n / 1e6:.0f} MB"


def _small(*parts: str) -> str:
    """One line of Discord's small grey text from the parts that aren't empty"""
    shown = [p for p in parts if p]
    return "-# " + "  ·  ".join(shown) if shown else ""


def _card(event: str, j: dict, status: str, lines: list[str]) -> Card:
    m = j.get("match") or {}
    title = label(m, j["title"])
    # the release name is only news when the title shows the matched name instead
    release = j["title"] if title != j["title"] else ""
    lines = [*lines, _small(release, _size(j.get("size")))]
    return Card(COLORS[event], status, title, [line for line in lines if line], m.get("poster"))


def added(j: dict, episodes: str = "") -> Card:
    """episodes: like "S02E04, S02E05" when only these finished of a pack still downloading"""
    took = ""
    if j.get("created") and j.get("finished"):
        minutes = round((j["finished"] - j["created"]) / 60)
        took = f"Downloaded <t:{int(j['created'])}:t>–<t:{int(j['finished'])}:t> ({minutes} min)"
    # no status line: good news is the title itself
    return _card("added", j, "", [f"**{episodes}**" if episodes else "", _small(took)])


def review(j: dict) -> Card:
    reasons = (j.get("match") or {}).get("reasons") or ["please check the match"]
    return _card("review", j, "🔎 Needs review", [f"• {r}" for r in reasons])


def stalled(j: dict, hours: float) -> Card:
    done = f"**{(j.get('progress') or 0):.0%}** downloaded, no progress for {hours:g} h"
    return _card("stalled", j, "⏸️ Download stalled", [done])


def failed(j: dict, what: str, error: str = "") -> Card:
    return _card("failed", j, f"❌ {what}", [f"> {error}" if error else ""])


def buttons(event: str, job_id: int | None, public_url: str, library: str) -> list[tuple[str, str, str]]:
    """Links back to magpie and, for added titles, to the media server. None without a public URL."""
    if not public_url:
        return []
    page = f"{public_url}/#job-{job_id}" if job_id is not None else public_url
    out = []
    if event == "added":
        go = f"{public_url}/api/jobs/go?id={job_id}" if job_id is not None else public_url
        out.append(("🍿", f"View on {library}", go))
    return [*out, ("🐦", "Open in magpie", page)]


# Settings' "Test": every design, with a made-up download
SAMPLE = {
    "id": None,
    "title": "Dexter.Resurrection.S01E04.1080p.WEB.h264-ETHEL",
    "size": 200_000_000,
    "progress": 0.62,
    "created": 1765525500,
    "finished": 1765527180,
    "match": {
        "id": 259909,
        "kind": "tv",
        "title": "Dexter: Resurrection",
        "year": 2025,
        "season": 1,
        "poster": "/k0etSQUWt4Vzoz40OhvzWjm68lC.jpg",
        "reasons": ["two shows with this name: picked the 2025 one", "no episode number in Bonus.mkv"],
    },
}


def samples() -> list[tuple[str, Card]]:
    return [
        ("added", added(SAMPLE, "S01E04")),
        ("review", review(SAMPLE)),
        ("stalled", stalled(SAMPLE, 6)),
        ("failed", failed(SAMPLE, "Download failed", "qBittorrent reports missing files")),
    ]
