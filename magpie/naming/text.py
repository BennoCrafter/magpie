"""Small helpers for names: comparing titles, making them safe as file names, reading guessit's answers."""

import difflib
import re
import unicodedata


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s.replace("&", " and ")).strip()


def similar(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, norm(a), norm(b)).ratio()


def safe(name: str) -> str:
    """Folder/file name Jellyfin and macOS both accept: "Dexter: Resurrection" -> "Dexter - Resurrection"."""
    name = name.replace(": ", " - ").replace(":", "-")
    return re.sub(r'[<>"/\\|?*\x00-\x1f]', "", name).strip(" .")


def first(v: object) -> object:
    return v[0] if isinstance(v, list) else v


def episodes(p: dict) -> list[int]:
    e = p.get("episode")
    return [x for x in (e if isinstance(e, list) else [e]) if isinstance(x, int)]


# --- fuzzy word matching: each word of a search must match a word exactly, as a prefix, as a substring, with one typo,
# or as scattered letters ("lotr"); better matches score higher


def within_one_edit(a: str, b: str) -> bool:
    if abs(len(a) - len(b)) > 1:
        return False
    i = j = edits = 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            i, j = i + 1, j + 1
            continue
        edits += 1
        if edits > 1:
            return False
        if len(a) > len(b):
            i += 1
        elif len(a) < len(b):
            j += 1
        elif i + 1 < len(a) and j + 1 < len(b) and a[i] == b[j + 1] and a[i + 1] == b[j]:  # swapped letters
            i, j = i + 2, j + 2
        else:
            i, j = i + 1, j + 1
    return edits + (len(a) - i) + (len(b) - j) <= 1


def is_subsequence(t: str, s: str) -> bool:
    it = iter(s)
    return all(c in it for c in t)


def word_score(t: str, w: str) -> float:
    if w == t:
        return 10
    if w.startswith(t):
        return 6 + 2 * len(t) / len(w)
    if t in w:
        return 3
    # years etc. must match exactly, no typo tolerance
    typo = len(t) >= 4 and not t.isdigit() and (within_one_edit(t, w) or within_one_edit(t, w[: len(t)]))
    return 2 if typo else 0


def text_score(query: str, name: str) -> float:
    """0 = no match; otherwise higher is better."""
    q = norm(query)
    if not q:
        return 1
    n = norm(name)
    words, compact, total = n.split(), n.replace(" ", ""), 0.0
    for t in q.split():
        best = max((word_score(t, w) for w in words), default=0)
        if best:
            total += best
        elif not t.isdigit() and is_subsequence(t, compact):
            total += 1
        else:
            return 0
    if q in n:
        total += 5
    return total - len(n) / 1000  # tie-break: shorter names first
