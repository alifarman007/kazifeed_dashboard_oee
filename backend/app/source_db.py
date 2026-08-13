"""Thin access layer for the live VSCADA_3 SQL Server.

Rules of engagement with this server (SQL Server 2012 Express on old
hardware, see CLAUDE.md):
  - short-lived connections, one per operation
  - TDS 7.0 only (newer handshakes fail against the unpatched 2012 RTM)
  - [Dosing Report] may ONLY be queried as
        WHERE materialId IN (...) AND batchId BETWEEN lo AND hi
    anything else scans 4.1M rows and times out
  - never SELECT the image column of AlarmSetup (219 KB blobs per row)
"""
from __future__ import annotations

import pymssql

from .config import settings


def connect(timeout: int = 60):
    return pymssql.connect(
        server=settings.mssql_host,
        port=settings.mssql_port,
        user=settings.mssql_user,
        password=settings.mssql_password,
        database=settings.mssql_database,
        timeout=timeout,
        login_timeout=10,
        tds_version=settings.mssql_tds_version,
    )


def fetch_all(sql: str, params: tuple = (), timeout: int = 60) -> list[tuple]:
    conn = connect(timeout=timeout)
    try:
        cur = conn.cursor()
        cur.execute(sql, params)
        return cur.fetchall()
    finally:
        conn.close()


# ---------------------------------------------------------------- batches

def fetch_new_batches(after_id: int) -> list[tuple]:
    """(id, batchId, scheduleId, batchNo, dateTime, recipeId, recipeName)"""
    return fetch_all(
        "SELECT id, batchId, scheduleId, batchNo, [dateTime], recipeId, recipeName "
        "FROM FinishedBatch WHERE id > %s ORDER BY id",
        (after_id,),
    )


# ---------------------------------------------------------------- alarms

def fetch_new_alarms(after_id: int) -> list[tuple]:
    """(id, code, msg, occur) — heap scan but cheap (~0.1s incremental)."""
    return fetch_all(
        "SELECT id, code, msg, occur FROM Alarm WHERE id > %s AND occur IS NOT NULL",
        (after_id,),
    )


def fetch_alarm_defs() -> list[tuple]:
    """(Address, Massage) — the image blob column is deliberately excluded."""
    return fetch_all("SELECT Address, Massage FROM AlarmSetup")


# ---------------------------------------------------------------- dosing

def fetch_distinct_material_ids() -> list[int]:
    """~11s on the source box; result is cached locally and refreshed daily."""
    rows = fetch_all(
        "SELECT materialId FROM [Dosing Report] GROUP BY materialId", timeout=120
    )
    return [int(r[0]) for r in rows]


def fetch_dosing_aggregates(material_ids: list[int], lo: float, hi: float) -> list[tuple]:
    """(batchId, lines, setKg, actKg, absDevKg, handLines) per batch in range.

    Index-friendly: one range seek per materialId. ~0.25s per production day.
    """
    if not material_ids:
        return []
    ids = ",".join(str(int(m)) for m in material_ids)
    return fetch_all(
        f"SELECT batchId, COUNT(*), SUM(setQty), SUM(actQty), "
        f"       SUM(ABS(actQty-setQty)), "
        f"       SUM(CASE WHEN RTRIM(scaleHand)='H' THEN 1 ELSE 0 END) "
        f"FROM [Dosing Report] "
        f"WHERE materialId IN ({ids}) AND batchId BETWEEN %s AND %s "
        f"GROUP BY batchId",
        (lo, hi),
        timeout=120,
    )


# ---------------------------------------------------------------- live snapshots

def fetch_demand() -> list[tuple]:
    """(ID, RecipeId, RecipeName, BatchQuantity, Totaldemand, finishdemand)"""
    return fetch_all(
        "SELECT ID, [Recipe Id], [Recipe Name], [Batch Quantity], "
        "Totaldemand, finishdemand FROM Demand",
        timeout=10,
    )


def fetch_batchmon() -> list[tuple]:
    """(Location, CSHID, CB, TB) — what is running where, right now."""
    return fetch_all("SELECT Location, CSHID, CB, TB FROM BATCHMON", timeout=10)
