"""Download jobs in SQLite; JSON columns are decoded on the way out."""

import json
import sqlite3
import threading
from pathlib import Path

JSON_COLUMNS = ("match", "files", "linked", "notified", "categories")
SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, title TEXT, url TEXT, size INTEGER, indexer TEXT, hash TEXT,
  status TEXT,            -- downloading, review, linked, error, cancelled
  progress REAL DEFAULT 0, speed REAL, eta INTEGER, state TEXT,
  match TEXT, files TEXT, confidence TEXT, confirmed INTEGER DEFAULT 0,
  linked TEXT,            -- JSON list of library paths this job created
  error TEXT, notified TEXT DEFAULT '[]', stalled_since REAL, cleaned INTEGER DEFAULT 0, created REAL, finished REAL,
  categories TEXT,        -- JSON list: the indexer's categories of the release, for the folder rules
  target TEXT,            -- the library folder it goes to (shows, movies, a rule's)
  imported INTEGER DEFAULT 0  -- added in the client by hand, not by magpie: never cleaned up
);
"""
# columns added since the first release; databases made before get them on start
ADDED = ("categories TEXT", "target TEXT", "imported INTEGER DEFAULT 0")


class JobStore:
    def __init__(self, file: Path) -> None:
        self._lock = threading.Lock()
        self._db = sqlite3.connect(file, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.executescript(SCHEMA)
        for column in ADDED:
            try:
                self._db.execute(f"ALTER TABLE jobs ADD COLUMN {column}")
            except sqlite3.OperationalError:  # already there
                pass

    def _execute(self, sql: str, args: tuple) -> tuple[int | None, list[dict]]:
        with self._lock:
            cur = self._db.execute(sql, args)
            return cur.lastrowid, [dict(r) for r in cur]

    def all(self, where: str = "1", *args: object) -> list[dict]:
        rows = self._execute(f"SELECT * FROM jobs WHERE {where} ORDER BY id DESC", args)[1]
        for r in rows:
            for c in JSON_COLUMNS:
                r[c] = json.loads(r[c]) if r[c] else None
        return rows

    def get(self, job_id: int) -> dict:
        rows = self.all("id=?", job_id)
        if not rows:
            raise ValueError("no such job")
        return rows[0]

    def add(self, **cols: object) -> int:
        return self._execute(
            f"INSERT INTO jobs ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
            tuple(cols.values()),
        )[0]

    def update(self, job_id: int, **cols: object) -> None:
        values = [json.dumps(v) if k in JSON_COLUMNS and v is not None else v for k, v in cols.items()]
        self._execute(f"UPDATE jobs SET {', '.join(f'{k}=?' for k in cols)} WHERE id=?", (*values, job_id))

    def delete(self, job_id: int, statuses: tuple[str, ...]) -> None:
        self._execute(
            f"DELETE FROM jobs WHERE id=? AND status IN ({', '.join('?' * len(statuses))})",
            (job_id, *statuses),
        )
