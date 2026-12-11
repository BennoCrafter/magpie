""" "Best match" for one-word searches like "obsession": text alone ties, so the title guessit reads from the name
counts most."""

from magpie.models import Query, Release
from magpie.naming.text import norm, text_score
from magpie.plugins.core import Option, register
from magpie.plugins.scorers.base import Scorer


@register
class Title(Scorer):
    name = "title"
    label = "Title equals the search"
    description = 'Compares the title read from the release name with the search, so "obsession" puts "Obsession (1976)" above "Fatal Obsession".'
    options = (
        Option("exact", "Exact title", 20.0, "The release's title is exactly the search."),
        Option(
            "same_words",
            "Same words (one typo allowed)",
            15.0,
            'Extra words ("Fatal Obsession") don\'t count.',
        ),
        Option("edge", "Title starts or ends with the search", 4.0, more=True),
    )

    def score(self, release: Release, query: Query) -> float:
        q, name = norm(query.title), norm(release.meta.get("name") or "")
        if not q or not name:
            return 0
        if name == q:
            return self.opt("exact")
        if len(name.split()) == len(q.split()) and text_score(q, name) > 0:
            return self.opt("same_words")
        return self.opt("edge") if name.startswith(f"{q} ") or name.endswith(f" {q}") else 0
