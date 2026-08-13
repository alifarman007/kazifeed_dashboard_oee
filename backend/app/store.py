"""Local SQLite mirror of the immutable VSCADA event history.

All dashboard analytics read from this store; the live SQL Server is only
touched by the incremental sync (see sync.py) and two tiny live-status
queries. Past events never change, so the mirror only ever appends.
"""
from __future__ import annotations

import sqlite3
import threading
from datetime import datetime

from .config import SQLITE_PATH, settings

_lock = threading.Lock()  # serializes writers; readers go lock-free
_local = threading.local()
_schema_ready = False

ISO = "%Y-%m-%d %H:%M:%S"


def db() -> sqlite3.Connection:
    """One connection PER THREAD. With WAL mode this gives request-handler
    threads snapshot isolation from the sync thread's in-flight write
    transactions (a single shared connection let readers see uncommitted
    mid-transaction state during the bulk initial sync)."""
    conn = getattr(_local, "conn", None)
    if conn is None:
        global _schema_ready
        conn = sqlite3.connect(str(SQLITE_PATH), timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=30000")
        with _lock:
            if not _schema_ready:
                _init_schema(conn)
                _schema_ready = True
        _local.conn = conn
    return conn


def _init_schema(c: sqlite3.Connection) -> None:
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS batches(
            id INTEGER PRIMARY KEY,          -- FinishedBatch.id
            batch_id REAL NOT NULL,
            schedule_id INTEGER,
            batch_no INTEGER,
            dt TEXT NOT NULL,                -- naive plant-local 'YYYY-MM-DD HH:MM:SS'
            recipe_id TEXT,
            recipe_name TEXT,
            is_production INTEGER NOT NULL,
            gap_min REAL                     -- minutes since previous batch (any recipe)
        );
        CREATE INDEX IF NOT EXISTS ix_batches_dt ON batches(dt);
        CREATE INDEX IF NOT EXISTS ix_batches_batchid ON batches(batch_id);

        CREATE TABLE IF NOT EXISTS alarms(
            id INTEGER PRIMARY KEY,          -- Alarm.id
            code INTEGER,
            msg TEXT,
            occur TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_alarms_occur ON alarms(occur);

        CREATE TABLE IF NOT EXISTS alarm_defs(
            address INTEGER PRIMARY KEY,
            message TEXT
        );

        CREATE TABLE IF NOT EXISTS batch_dosing(
            batch_id REAL PRIMARY KEY,
            lines INTEGER NOT NULL,          -- 0 = queried, batch has no dosing rows
            set_kg REAL NOT NULL DEFAULT 0,
            act_kg REAL NOT NULL DEFAULT 0,
            abs_dev_kg REAL NOT NULL DEFAULT 0,
            hand_lines INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS sync_state(
            key TEXT PRIMARY KEY,
            value TEXT
        );
        """
    )
    c.commit()


# ------------------------------------------------------------- sync state

def get_state(key: str, default: str | None = None) -> str | None:
    row = db().execute("SELECT value FROM sync_state WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default


def set_state(key: str, value: str) -> None:
    with _lock:
        db().execute(
            "INSERT INTO sync_state(key,value) VALUES(?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )
        db().commit()


# ------------------------------------------------------------- writers

def _is_production(recipe_name: str | None) -> int:
    name = (recipe_name or "").lower()
    return 0 if any(p in name for p in settings.non_production_patterns) else 1


def insert_batches(rows: list[tuple]) -> int:
    """rows: (id, batchId, scheduleId, batchNo, dateTime, recipeId, recipeName)"""
    if not rows:
        return 0
    with _lock:
        c = db()
        c.executemany(
            "INSERT OR IGNORE INTO batches"
            "(id, batch_id, schedule_id, batch_no, dt, recipe_id, recipe_name, is_production)"
            " VALUES(?,?,?,?,?,?,?,?)",
            [
                (
                    int(r[0]),
                    float(r[1]),
                    int(r[2]) if r[2] is not None else None,
                    int(r[3]) if r[3] is not None else None,
                    r[4].strftime(ISO) if isinstance(r[4], datetime) else str(r[4]),
                    str(r[5]) if r[5] is not None else None,
                    str(r[6]) if r[6] is not None else None,
                    _is_production(r[6]),
                )
                for r in rows
            ],
        )
        # (re)compute gap_min from the completion-to-completion delta over ALL
        # batches ordered by time — for new rows AND for any row at/after the
        # oldest newly-inserted dt (a late-arriving older row displaces its
        # successor's gap, which must be refreshed too).
        min_new_dt = min(
            r[4].strftime(ISO) if isinstance(r[4], datetime) else str(r[4])
            for r in rows
        )
        c.execute(
            """
            WITH ordered AS (
                SELECT id,
                       (julianday(dt) - julianday(LAG(dt) OVER (ORDER BY dt, id))) * 1440.0
                       AS g
                FROM batches
            )
            UPDATE batches SET gap_min = (SELECT g FROM ordered WHERE ordered.id = batches.id)
            WHERE gap_min IS NULL OR batches.dt >= ?
            """,
            (min_new_dt,),
        )
        c.commit()
        return len(rows)


def insert_alarms(rows: list[tuple]) -> int:
    """rows: (id, code, msg, occur)"""
    if not rows:
        return 0
    with _lock:
        db().executemany(
            "INSERT OR IGNORE INTO alarms(id, code, msg, occur) VALUES(?,?,?,?)",
            [
                (
                    int(r[0]),
                    int(r[1]) if r[1] is not None else None,
                    (r[2] or "").strip() or None,
                    r[3].strftime(ISO) if isinstance(r[3], datetime) else str(r[3]),
                )
                for r in rows
            ],
        )
        db().commit()
        return len(rows)


def replace_alarm_defs(rows: list[tuple]) -> None:
    with _lock:
        c = db()
        c.execute("DELETE FROM alarm_defs")
        c.executemany(
            "INSERT OR REPLACE INTO alarm_defs(address, message) VALUES(?,?)",
            [(int(r[0]), (r[1] or "").strip()) for r in rows],
        )
        c.commit()


def upsert_batch_dosing(rows: list[tuple]) -> None:
    """rows: (batchId, lines, setKg, actKg, absDevKg, handLines)"""
    if not rows:
        return
    with _lock:
        db().executemany(
            "INSERT OR REPLACE INTO batch_dosing"
            "(batch_id, lines, set_kg, act_kg, abs_dev_kg, hand_lines) VALUES(?,?,?,?,?,?)",
            [
                (
                    float(r[0]),
                    int(r[1]),
                    float(r[2] or 0),
                    float(r[3] or 0),
                    float(r[4] or 0),
                    int(r[5] or 0),
                )
                for r in rows
            ],
        )
        db().commit()


def invalidate_dosing_since(cutoff_iso: str) -> None:
    """Drop cached dosing aggregates for batches completed at/after `cutoff`
    (ISO local) so the next ensure_dosing refetches them from the source."""
    with _lock:
        db().execute(
            "DELETE FROM batch_dosing WHERE batch_id IN "
            "(SELECT batch_id FROM batches WHERE dt >= ?)",
            (cutoff_iso,),
        )
        db().commit()


def mark_dosing_empty(batch_ids: list[float]) -> None:
    """Record that these batches were queried and genuinely have no dosing rows."""
    if not batch_ids:
        return
    with _lock:
        db().executemany(
            "INSERT OR IGNORE INTO batch_dosing(batch_id, lines) VALUES(?, 0)",
            [(float(b),) for b in batch_ids],
        )
        db().commit()
