from magpie.plugins.core import Plugin


class Recognizer(Plugin):
    """Reads a release name into fields of Release.meta."""

    kind = "recognizer"
    section = "search"
    switchable = True

    def recognize(self, title: str) -> dict:
        raise NotImplementedError
