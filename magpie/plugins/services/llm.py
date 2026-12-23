"""The LLM: fallback when guessit + TMDB find nothing, and typo fixes for searches. Every provider goes through the
OpenAI-compatible API (Ollama, LM Studio, OpenAI, Claude, Gemini, OpenRouter, or any URL)"""

import json
import re

from magpie import app, plugins
from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.services.base import Service

PROVIDERS = {  # name -> (label, API URL, default model)
    "ollama": ("Ollama (on your server)", "http://localhost:11434/v1", "qwen3:4b"),
    "lmstudio": ("LM Studio", "http://localhost:1234/v1", ""),
    "openai": ("ChatGPT (OpenAI)", "https://api.openai.com/v1", ""),
    "anthropic": ("Claude (Anthropic)", "https://api.anthropic.com/v1", "claude-opus-5-5"),
    "gemini": ("Gemini (Google)", "https://generativelanguage.googleapis.com/v1beta/openai", ""),
    "openrouter": ("OpenRouter", "https://openrouter.ai/api/v1", ""),
    "custom": ("Other OpenAI-compatible API", "", ""),
}


@register
class Llm(Service):
    name = "llm"
    label = "LLM"
    description = (
        "Helps with unclear release names and typos in searches. magpie asks it only when it can't tell by itself. A "
        "small local model is enough; a cloud model is more accurate but costs a little per question."
    )
    section = "matching"
    connection = True
    options = (
        Option("provider", "Provider", "ollama", choices=tuple((k, v[0]) for k, v in PROVIDERS.items())),
        Option(
            "url",
            "API URL",
            "",
            "Leave empty for the provider's usual address. For Ollama on another machine, use something like "
            "http://myserver:11434/v1.",
            env=("LLM_URL", "OLLAMA_URL"),
        ),
        Option(
            "key",
            "API key",
            "",
            "Cloud providers (OpenAI, Anthropic, Google, OpenRouter) need one. Ollama doesn't.",
            env="LLM_KEY",
            secret=True,
        ),
        Option(
            "model",
            "Model",
            "",
            "Leave empty for the provider's default. That is qwen3:4b on Ollama and claude-opus-5-5 on Claude.",
            suggest=True,
            env=("LLM_MODEL", "OLLAMA_MODEL"),
        ),
        Option(
            "timeout",
            "Timeout (s)",
            60,
            "A local model on a small server can take a while to answer the first time.",
            min=5,
            max=600,
            more=True,
        ),
    )

    def model(self) -> str:
        return self.opt("model") or PROVIDERS[self.opt("provider")][2]

    def base(self) -> str:
        url = (self.opt("url") or PROVIDERS[self.opt("provider")][1]).rstrip("/")
        # OLLAMA_URL used to be the server root; the OpenAI API lives under /v1, or a version of its own (Gemini)
        return url if re.search(r"/v\d", url) else f"{url}/v1"

    def headers(self) -> dict[str, str]:
        key = self.opt("key")
        return {
            "Content-Type": "application/json",
            **({"Authorization": f"Bearer {key}"} if key else {}),
            # Anthropic's own endpoints (like /v1/models) want these; its chat/completions takes the Bearer key
            **(
                {"x-api-key": key, "anthropic-version": "2023-06-01"}
                if key and self.opt("provider") == "anthropic"
                else {}
            ),
        }

    def ask(self, prompt: str) -> str:
        if self.opt("provider") == "ollama":  # its own API can turn thinking off; through /v1 qwen3 thinks for a minute
            r = request(
                f"{self.base().removesuffix('/v1')}/api/chat",
                {
                    "model": self.model(),
                    "messages": [{"role": "user", "content": prompt}],
                    "think": False,
                    "format": "json",
                    "stream": False,
                    "keep_alive": "30m",
                },
                headers=self.headers(),
                timeout=self.opt("timeout"),
            )
            return r["message"]["content"]
        r = request(
            f"{self.base()}/chat/completions",
            {
                "model": self.model(),
                "messages": [{"role": "user", "content": prompt}],
                "response_format": {"type": "json_object"},
            },
            headers=self.headers(),
            timeout=self.opt("timeout"),
        )
        return r["choices"][0]["message"]["content"]

    def models(self) -> list[str]:
        limit = "?limit=1000" if self.opt("provider") == "anthropic" else ""  # Anthropic pages 20 by default
        return sorted(
            m["id"].removeprefix("models/")  # Gemini's list has it, its docs and people don't
            for m in request(f"{self.base()}/models{limit}", headers=self.headers(), timeout=10)["data"]
        )

    def suggestions(self, key: str) -> list[str]:
        return self.models() if key == "model" else []

    def test(self) -> str:
        found, model = self.models(), self.model()
        answer = f"{PROVIDERS[self.opt('provider')][0]} answered: {len(found)} models"
        if not model:
            return f"{answer}; pick one"
        return answer if model in found else f"{answer}, but not {model}: pick another"


IDENTIFY = """Which movie or TV show does this text refer to? It is a torrent release name or a file path.
Text: {text}
Reply with JSON only: {{"title": "official English title", "year": number or null, "type": "movie" or "tv", "season": number or null, "episode": number or null}}"""

SPELL = """Someone typed this into a movie and TV show search: quickly, maybe with typos, missing letters or words cut short.
For example "brakin bad" means Breaking Bad and "how i met yo mo" means How I Met Your Mother.
If it means no real movie or show, reply with the search itself.
Search: {text}
Which movie or TV show do they most likely mean? Reply with JSON only: {{"title": "its official title"}}"""


def on() -> bool:
    """Switched on in Settings; off means never asked."""
    return app.settings.plugin("service", "llm")["enabled"]


def guess(text: str, prompt: str = IDENTIFY) -> dict | None:
    if not on():
        return None
    try:
        answer = plugins.get("service", "llm").ask(prompt.format(text=text))
        # thinking models may wrap the JSON in prose or <think> blocks
        found = re.search(r"\{.*\}", answer, re.S)
        g = json.loads(found[0]) if found else None
        return g if isinstance(g, dict) and isinstance(g.get("title"), str) and g["title"].strip() else None
    except Exception:
        return None  # the LLM is only a fallback; no answer means "no match"
