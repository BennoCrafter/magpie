"""Audio and subtitle languages from the words of a release name. guessit reads languages too, but gets the ways
trackers mark subtitles wrong ("ITA ENG SUB ENG ITA", "Korean ENG SUB", "ESub"), and its words can't be changed."""

import re

from magpie.plugins.core import Option, register
from magpie.plugins.recognizers.base import Recognizer

LANGS = {
    "DE": ["german", "deu", "ger", "deutsch"],
    "EN": ["eng", "english"],
    "IT": ["ita", "italian"],
    "FR": ["fre", "fra", "french", "vff", "truefrench"],
    "ES": ["spa", "spanish", "esp", "latino", "castellano"],
    "RU": ["rus", "russian"],
    "JA": ["jpn", "jap", "japanese"],
    "KO": ["kor", "korean"],
    "HI": ["hin", "hindi"],
    "PT": ["por", "portuguese"],
    "NL": ["dut", "dutch", "nld"],
    "PL": ["pol", "polish"],
    "MULTI": ["multi", "dual"],
}
SUB_MARK = re.compile(r"^(sub|subs|subbed|subtitles?|softsub|hardsub|vostfr)$")


@register
class Languages(Recognizer):
    name = "languages"
    label = "Audio and subtitle languages"
    description = (
        "Reads which languages a release has, and which of them are subtitles: the Audio filter and the badges use it. "
        "MULTI or DUAL counts as every language."
    )
    options = (
        Option(
            "languages",
            "Language words",
            LANGS,
            'Words in a release name that mean each language; add one if a tracker writes "VOSTFR" or "Tamil" its own way.',
            more=True,
        ),
    )

    def recognize(self, title: str) -> dict:
        words = " ".join(re.sub(r"[._\[\]()+-]+", " ", title.lower()).split()).split(" ")
        return languages(words, {w: code for code, ws in self.opt("languages").items() for w in ws})


SHORT = {"de", "en", "it", "fr", "es", "nl", "pt", "pl", "ru"}


def languages(words: list[str], langs: dict[str, str]) -> dict:
    """ "ITA ENG SUB ENG ITA": languages after a SUB marker are subtitles; "Korean ENG SUB" puts one just before it."""
    audio, subs, after_sub = [], [], False
    for i, w in enumerate(words):
        if SUB_MARK.match(w):
            after_sub = True
            continue
        if re.fullmatch(r"esubs?|engsubs?", w):
            subs.append("EN")
            continue
        if re.fullmatch(r"msubs?", w):
            subs.append("MULTI")
            continue
        # two-letter codes ("NL Subs") only count next to a SUB marker; alone they collide with words like "it"
        next_is_sub = i + 1 < len(words) and bool(SUB_MARK.match(words[i + 1]))
        code = langs.get(w) or (w.upper() if (next_is_sub or after_sub) and w in SHORT else None)
        if not code:
            continue
        sub_next = next_is_sub and not any(x in langs for x in words[i + 2 :])
        (subs if after_sub or sub_next else audio).append(code)
    return {"audio": list(dict.fromkeys(audio)), "subs": list(dict.fromkeys(subs))}
