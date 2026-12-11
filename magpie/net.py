"""One stdlib HTTP helper for every service client."""

import json
import urllib.parse
import urllib.request
from typing import Any


def request(
    url: str,
    data: object = None,
    headers: dict[str, str] | None = None,
    opener: urllib.request.OpenerDirector | None = None,
    timeout: float = 30,
    raw: bool = False,
) -> Any:
    """GET, or POST when data is given (dict -> form, anything else -> JSON). Returns parsed JSON or text."""
    body = None
    headers = {
        "User-Agent": "magpie",
        **(headers or {}),
    }  # Discord's Cloudflare blocks urllib's default agent
    if isinstance(data, dict) and headers.get("Content-Type") != "application/json":
        body = urllib.parse.urlencode(data).encode()
    elif data is not None:
        body = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, body, headers)
    with (opener or urllib.request.build_opener()).open(req, timeout=timeout) as r:
        text = r.read().decode()
    if raw:
        return text
    try:
        return json.loads(text) if text else None
    except ValueError:
        return text
