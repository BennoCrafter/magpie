from typing import ClassVar

from magpie.plugins.core import Plugin


class Filter(Plugin):
    """A row of choices above the results. The browser applies it: a release passes when meta[field] equals the
    choice (or contains it, for lists), or holds one of `always`."""

    kind = "filter"
    section = "search"
    switchable = True
    field: ClassVar[str] = ""
    always: ClassVar[tuple[str, ...]] = ()
    from_results: ClassVar[bool] = False  # offer only the choices found in the results

    def choices(self) -> list[tuple[str, str]]:
        """(value, label) pairs; "Any" is added by the browser."""
        raise NotImplementedError

    def definition(self) -> dict:
        return {
            "key": self.name,
            "label": self.label,
            "field": self.field,
            "choices": self.choices(),
            "always": list(self.always),
            "from_results": self.from_results,
        }
