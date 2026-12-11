"""Login sessions: a signed cookie instead of the browser's own login prompt."""

import hashlib
import hmac
import secrets
import time
from pathlib import Path

from magpie.store.settings import Settings

DAYS = 30


class Sessions:
    def __init__(self, secret_file: Path, settings: Settings) -> None:
        self.secret_file = secret_file
        self.settings = settings

    def _secret(self) -> bytes:
        if not self.secret_file.exists():
            self.secret_file.write_text(secrets.token_hex(32))
            self.secret_file.chmod(0o600)
        return self.secret_file.read_text().encode()

    def _sign(self, username: str, expires: int) -> str:
        # the stored password hash is signed too, so changing the login signs every browser out
        message = f"{username}|{expires}|{self.settings.get()['password']}".encode()
        return hmac.new(self._secret(), message, hashlib.sha256).hexdigest()

    def token(self) -> str:
        expires = int(time.time()) + DAYS * 86400
        return f"{expires}.{self._sign(self.settings.get()['username'], expires)}"

    def check(self, token: str) -> bool:
        expires, _, signature = token.partition(".")
        if not expires.isdigit() or int(expires) < time.time():
            return False
        return hmac.compare_digest(signature, self._sign(self.settings.get()["username"], int(expires)))
