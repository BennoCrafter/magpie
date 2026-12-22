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
    description = 'Every word you search for has to appear in the name. Beginnings of words, one typo and initials like "lotr" count too.'
    options = (Option("cap", "At most", 25.0, "Caps what a long, word-for-word match can add.", more=True),)

    def score(self, release: Release, query: Query) -> float:
        return min(text_score(query.title, release.title), self.opt("cap")) if query.title else 0
