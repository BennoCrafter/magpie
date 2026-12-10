"""Ollama: fallback when guessit + TMDB find nothing, and typo fixes for searches."""

import json
import os

from services.http import request

URL, MODEL = (
    os.environ.get("OLLAMA_URL", "http://localhost:11434"),
    os.environ.get("OLLAMA_MODEL", "qwen3:4b"),
)

IDENTIFY = """Which movie or TV show does this text refer to? It is a torrent release name or a file path.
Text: {text}
Reply with JSON only: {{"title": "official English title", "year": number or null, "type": "movie" or "tv", "season": number or null, "episode": number or null}}"""

SPELL = """Fix the spelling of this movie or TV show search. Keep every word the user meant, only correct typos.
Search: {text}
Reply with JSON only: {{"title": "corrected official title"}}"""


def guess(text: str, prompt: str = IDENTIFY) -> dict | None:
    try:
        r = request(
            f"{URL}/api/generate",
            {
                "model": MODEL,
                "prompt": prompt.format(text=text),
                "format": "json",
                "stream": False,
                "think": False,
            },
            headers={"Content-Type": "application/json"},
            timeout=60,
        )
        g = json.loads(r["response"])
        return g if isinstance(g, dict) and isinstance(g.get("title"), str) and g["title"].strip() else None
    except Exception:
        return None  # the LLM is only a fallback; no answer means "no match"
