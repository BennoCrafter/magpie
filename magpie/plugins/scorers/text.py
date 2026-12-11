"""Every word of the search must match a name word exactly, as a prefix, as a substring, with one typo, or as
scattered letters ("lotr"); better matches score higher."""

from magpie.models import Query, Release
from magpie.naming.text import text_score
from magpie.plugins.core import Option, register
from magpie.plugins.scorers.base import Scorer


@register
class Text(Scorer):
    name = "text"
    label = "Words of the search in the name"
    description = 'Each word must match a name word exactly, as a prefix, as a substring, with one typo, or as scattered letters ("lotr").'
    options = (
        Option("cap", "At most", 25.0, "Limits how much a long, word-for-word match can add.", more=True),
    )

    def score(self, release: Release, query: Query) -> float:
        return min(text_score(query.title, release.title), self.opt("cap")) if query.title else 0
