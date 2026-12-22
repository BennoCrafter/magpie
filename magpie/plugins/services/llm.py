"""The LLM: fallback when guessit + TMDB find nothing, and typo fixes for searches. Claude goes through Anthropic's own
API; every other provider through the OpenAI-compatible one (Ollama, LM Studio, OpenAI, OpenRouter, or any URL)."""

import json
import re

import anthropic

from magpie import app, plugins
from magpie.net import request
from magpie.plugins.core import Option, register
from magpie.plugins.services.base import Service

PROVIDERS = {  # name -> (label, API URL, default model)
    "ollama": ("Ollama (on your server)", "http://localhost:11434/v1", "qwen3:4b"),
    "lmstudio": ("LM Studio", "http://localhost:1234/v1", ""),
    "openai": ("ChatGPT (OpenAI)", "https://api.openai.com/v1", ""),
    "anthropic": ("Claude (Anthropic)", "https://api.anthropic.com", "claude-opus-5-5"),
    "openrouter": ("OpenRouter", "https://openrouter.ai/api/v1", ""),
    "custom": ("Other OpenAI-compatible API", "", ""),
}
# these Claude models can hand a declined request to another model on Anthropic's side
FALLBACK_MODELS = {"claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}


@register
class Llm(Service):
    name = "llm"
    label = "LLM"
    description = (
        "magpie asks it only when it can't tell what a release is, and to fix typos in searches. A small local model "
        "is enough. A cloud model is more accurate but costs a little per question."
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
            "Cloud providers (OpenAI, Anthropic, OpenRouter) need one. Ollama doesn't.",
            env="LLM_KEY",
            secret=True,
        ),
        Option(
            "model",
            "Model",
            "",
            "Pick one of the provider's models, or leave empty for its default (qwen3:4b on Ollama, claude-opus-5-5 "
            "on Claude).",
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
        if self.opt("provider") == "anthropic":
            return url
        # OLLAMA_URL used to be the server root; the OpenAI API lives under /v1
        return url if url.endswith("/v1") else f"{url}/v1"

    def headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            **({"Authorization": f"Bearer {k}"} if (k := self.opt("key")) else {}),
        }

    def claude(self) -> anthropic.Anthropic:
        return anthropic.Anthropic(
            api_key=self.opt("key") or None, base_url=self.base(), timeout=self.opt("timeout")
        )

    def ask(self, prompt: str) -> str:
        if self.opt("provider") == "anthropic":
            model = self.model()
            params = {"model": model, "max_tokens": 16000, "messages": [{"role": "user", "content": prompt}]}
            if model in FALLBACK_MODELS:
                r = self.claude().beta.messages.create(
                    **params, betas=["server-side-fallback-2026-07-01"], fallbacks="default"
                )
            else:
                r = self.claude().messages.create(**params)
            if r.stop_reason == "refusal":
                return ""
            return "".join(b.text for b in r.content if b.type == "text")
        if (
            self.opt("provider") == "ollama"
        ):  # its own API can turn thinking off; through /v1 qwen3 thinks for a minute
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
        if self.opt("provider") == "anthropic":
            return [m.id for m in self.claude().models.list()]
        return sorted(
            m["id"] for m in request(f"{self.base()}/models", headers=self.headers(), timeout=10)["data"]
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
