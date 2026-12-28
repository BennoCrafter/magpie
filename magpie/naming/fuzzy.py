"""A misspelled search -> the known title it most looks like: every word has to resemble one of the title's."""

import math
from difflib import SequenceMatcher

from magpie.naming.text import norm

SURE = 0.78  # below this, look-alikes are chance: "sevrence sesaon" is 0.75 like "Seven Seconds"


def best_match(search: str, titles: list[dict]) -> dict | None:
    """The closest title, well-known ones first when it's near; None when nothing is close enough."""
    words = norm(search).split()
    if not words:
        return None
    # one matcher per word, with the score of every title word it has seen: titles share most of theirs
    matchers = [(w, SequenceMatcher(b=w, autojunk=False), {}) for w in words]
    whole = SequenceMatcher(b="".join(words), autojunk=False)
    best, top = None, 0.0
    for t in titles:
        names = (t["title"], *t.get("also", ()))  # also: its titles in other languages
        score = max(closeness(words, matchers, whole, norm(n).split()) for n in names)
        if score >= SURE:
            score += 0.02 * math.log10(1 + (t.get("votes", t["popularity"]) or 0))
            if score > top:
                best, top = t, score
    return best


def closeness(words: list[str], matchers: list, whole: SequenceMatcher, name: list[str]) -> float:
    """0 to 1: how well the words are found in the title, and a little for how much of the title they cover."""
    if not name or any(w.isdigit() and w not in name for w in words):  # "tenet 2" isn't "Tenet"
        return 0
    together, compact = "".join(words), "".join(name)
    left, found, covered = list(name), 0.0, 0
    for w, matcher, seen in matchers:
        for n in left:
            if n not in seen:
                seen[n] = word_closeness(w, n, matcher)
        n = max(left, key=seen.__getitem__, default=None)
        if n is None or seen[n] < 0.5:
            found = 0
            break
        left.remove(n)
        found += seen[n] * len(w)
        covered += len(n)
    score = 0.85 * found / len(together) + 0.15 * covered / len(compact) if found else 0
    if score < 0.9:  # spaces elsewhere: "spiderman"
        score = max(score, 0.97 * ratio(whole, compact))
    if len(words) == 1 and len(name) >= 3 and 3 <= len(together) <= 6:
        letters = "".join(n[0] for n in name)
        for initials in (letters, letters[1:]) if name[0] == "the" else (letters,):  # "tbbt", "lotr"
            if together == initials:
                score = max(score, 0.9)
            elif len(together) >= 4 and initials.startswith(together):
                score = max(score, 0.85)
    return score


def word_closeness(w: str, n: str, matcher: SequenceMatcher) -> float:
    if w == n:
        return 1
    if w.isdigit():
        return 0
    if n.startswith(w):  # not typed to the end: "harry pot"
        return 0.75 + 0.25 * len(w) / len(n)
    return ratio(matcher, n)


def ratio(matcher: SequenceMatcher, text: str) -> float:
    matcher.set_seq1(text)
    return matcher.ratio() if matcher.real_quick_ratio() >= 0.5 and matcher.quick_ratio() >= 0.5 else 0
