"""Where captains have been. SQLite behind a small repository, so it is easy to swap."""

import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel, Field


class NewEntry(BaseModel):
    body_id: str
    distance_ly: float = Field(ge=0)


class Entry(NewEntry):
    id: int
    visited_at: datetime


class FlightLog:
    def __init__(self, path: Path) -> None:
        self._path = path
        with closing(self._connect()) as db, db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, body_id TEXT NOT NULL,"
                " distance_ly REAL NOT NULL, visited_at TEXT NOT NULL)"
            )

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self._path)
        db.row_factory = sqlite3.Row
        return db

    def add(self, entry: NewEntry) -> Entry:
        now = datetime.now(UTC)
        with closing(self._connect()) as db, db:
            cursor = db.execute(
                "INSERT INTO visits (body_id, distance_ly, visited_at) VALUES (?, ?, ?)",
                (entry.body_id, entry.distance_ly, now.isoformat()),
            )
        return Entry(id=cursor.lastrowid or 0, visited_at=now, **entry.model_dump())

    def recent(self, limit: int = 50) -> list[Entry]:
        with closing(self._connect()) as db:
            rows = db.execute("SELECT * FROM visits ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [Entry(**dict(row)) for row in rows]
