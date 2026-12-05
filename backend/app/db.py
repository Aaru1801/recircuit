"""Inventory storage: one SQLite table in the runtime dir (stdlib sqlite3).

Every call opens a short-lived connection while holding a process-wide lock, so the
functions are safe to call from FastAPI's worker threads. The table is created on
first use (and recreated if someone deletes the database file while the app runs).
"""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from .config import get_settings
from .models import InventoryItem, InventoryItemIn, InventoryPatch, TestRecord

_SCHEMA = """
CREATE TABLE IF NOT EXISTS inventory (
    id                TEXT PRIMARY KEY,
    kind              TEXT NOT NULL,
    component_type    TEXT NOT NULL,
    label             TEXT NOT NULL,
    source_scan_id    TEXT,
    source_item_label TEXT,
    status            TEXT NOT NULL,
    tests_json        TEXT NOT NULL DEFAULT '[]',
    notes             TEXT,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inventory_by_source ON inventory (source_scan_id, component_type);
"""

_lock = threading.Lock()


def db_path() -> Path:
    return get_settings().runtime_dir / "recircuit.db"


@contextmanager
def _transaction() -> Iterator[sqlite3.Connection]:
    path = db_path()
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(path, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            conn.executescript(_SCHEMA)
            with conn:  # commits on success, rolls back on error
                yield conn
        finally:
            conn.close()


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _tests_json(tests: list[TestRecord]) -> str:
    return json.dumps([t.model_dump() for t in tests])


def _to_item(row: sqlite3.Row) -> InventoryItem:
    data = dict(row)
    data["tests"] = json.loads(data.pop("tests_json"))
    return InventoryItem.model_validate(data)


def _get(conn: sqlite3.Connection, item_id: str) -> InventoryItem | None:
    row = conn.execute("SELECT * FROM inventory WHERE id = ?", (item_id,)).fetchone()
    return _to_item(row) if row else None


def _insert(conn: sqlite3.Connection, item: InventoryItemIn, now: str) -> InventoryItem:
    item_id = "inv_" + uuid.uuid4().hex[:12]
    conn.execute(
        "INSERT INTO inventory (id, kind, component_type, label, source_scan_id, source_item_label,"
        " status, tests_json, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            item_id,
            item.kind,
            item.component_type,
            item.label,
            item.source_scan_id,
            item.source_item_label,
            item.status,
            _tests_json(item.tests),
            item.notes,
            now,
            now,
        ),
    )
    return InventoryItem(**item.model_dump(), id=item_id, created_at=now, updated_at=now)


def list_items() -> list[InventoryItem]:
    with _transaction() as conn:
        rows = conn.execute("SELECT * FROM inventory ORDER BY rowid").fetchall()
    return [_to_item(r) for r in rows]


def get_item(item_id: str) -> InventoryItem | None:
    with _transaction() as conn:
        return _get(conn, item_id)


def add_item(item: InventoryItemIn) -> InventoryItem:
    with _transaction() as conn:
        return _insert(conn, item, _now())


def upsert_items(items: list[InventoryItemIn]) -> list[InventoryItem]:
    """Saves a batch in one transaction, in order.

    An item that shares (source_scan_id, component_type) with a stored one replaces its
    fields and keeps its id and created_at; an item without a scan id is always added.
    """
    now = _now()
    saved: list[InventoryItem] = []
    with _transaction() as conn:
        for item in items:
            row = None
            if item.source_scan_id is not None:
                row = conn.execute(
                    "SELECT id, created_at FROM inventory"
                    " WHERE source_scan_id = ? AND component_type = ? ORDER BY rowid LIMIT 1",
                    (item.source_scan_id, item.component_type),
                ).fetchone()
            if row is None:
                saved.append(_insert(conn, item, now))
                continue
            conn.execute(
                "UPDATE inventory SET kind = ?, label = ?, source_item_label = ?, status = ?,"
                " tests_json = ?, notes = ?, updated_at = ? WHERE id = ?",
                (
                    item.kind,
                    item.label,
                    item.source_item_label,
                    item.status,
                    _tests_json(item.tests),
                    item.notes,
                    now,
                    row["id"],
                ),
            )
            saved.append(
                InventoryItem(**item.model_dump(), id=row["id"], created_at=row["created_at"], updated_at=now)
            )
    return saved


def patch_item(item_id: str, patch: InventoryPatch) -> InventoryItem | None:
    """Applies the fields the client sent. Returns None when the id is unknown."""
    sent = patch.model_fields_set
    updates: dict[str, str | None] = {}
    if patch.label is not None:
        updates["label"] = patch.label
    if patch.status is not None:
        updates["status"] = patch.status
    if patch.tests is not None:
        updates["tests_json"] = _tests_json(patch.tests)
    if "notes" in sent:  # an explicit null clears the notes
        updates["notes"] = patch.notes
    with _transaction() as conn:
        if _get(conn, item_id) is None:
            return None
        if updates:
            updates["updated_at"] = _now()
            # Column names come from the fixed keys above, never from the request.
            assignments = ", ".join(f"{column} = ?" for column in updates)
            conn.execute(f"UPDATE inventory SET {assignments} WHERE id = ?", (*updates.values(), item_id))
        return _get(conn, item_id)


def delete_item(item_id: str) -> bool:
    with _transaction() as conn:
        return conn.execute("DELETE FROM inventory WHERE id = ?", (item_id,)).rowcount > 0


def clear_items() -> int:
    with _transaction() as conn:
        return conn.execute("DELETE FROM inventory").rowcount
