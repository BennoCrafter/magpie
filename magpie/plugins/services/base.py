from magpie.plugins.core import Plugin


class Service(Plugin):
    """Settings for a part that is always there (TMDB, the LLM, the library folders...)."""

    kind = "service"
