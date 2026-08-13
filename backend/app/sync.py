"""Incremental sync from the live VSCADA SQL Server into the SQLite mirror.

A daemon thread runs sync_once() every settings.sync_interval_sec seconds.
The first run performs the full historical pull (~45s total: 142K batches,
577K alarms); afterwards each cycle moves only new rows.

Dosing aggregates are NOT synced eagerly: analytics call ensure_dosing()
for the window they need, and past batches are cached forever.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from datetime import datetime, timedelta

from . import source_db, store
from .config import settings

log = logging.getLogger("oee.sync")

status: dict = {
    "started": False,
    "initial_sync_done": False,
    "last_sync": None,
    "last_error": None,
    "batches": 0,
    "alarms": 0,
    "source_ok": False,
}
_sync_lock = threading.Lock()


def _sync_batches() -> int:
    last = int(store.get_state("batches_last_id", "0") or 0)
    rows = source_db.fetch_new_batches(last)
    if rows:
        store.insert_batches(rows)
        store.set_state("batches_last_id", str(max(int(r[0]) for r in rows)))
    return len(rows)


def _sync_alarms() -> int:
    last = int(store.get_state("alarms_last_id", "0") or 0)
    rows = source_db.fetch_new_alarms(last)
    if rows:
        store.insert_alarms(rows)
        store.set_state("alarms_last_id", str(max(int(r[0]) for r in rows)))
    return len(rows)


def _refresh_alarm_defs_if_due() -> None:
    stamp = store.get_state("alarm_defs_refreshed")
    if stamp and datetime.fromisoformat(stamp) > datetime.now() - timedelta(hours=24):
        return
    store.replace_alarm_defs(source_db.fetch_alarm_defs())
    store.set_state("alarm_defs_refreshed", datetime.now().isoformat())


def get_material_ids(force: bool = False) -> list[int]:
    """Distinct materialIds of [Dosing Report] — required for every dosing query.
    Expensive on the source (~11s) so cached locally and refreshed daily."""
    stamp = store.get_state("materials_refreshed")
    cached = store.get_state("material_ids")
    fresh = stamp and datetime.fromisoformat(stamp) > datetime.now() - timedelta(
        hours=settings.materials_refresh_hours
    )
    if cached and fresh and not force:
        return json.loads(cached)
    ids = source_db.fetch_distinct_material_ids()
    if ids:
        # A material that appeared since the last refresh was missing from
        # every dosing aggregate cached in the meantime — those aggregates are
        # permanently wrong unless invalidated so ensure_dosing refetches them.
        if cached and set(ids) - set(json.loads(cached)):
            cutoff = stamp or (datetime.now() - timedelta(hours=48)).isoformat()
            store.invalidate_dosing_since(cutoff[:19].replace("T", " "))
            log.info("new materialIds appeared — invalidated dosing cache since %s", cutoff)
        store.set_state("material_ids", json.dumps(ids))
        store.set_state("materials_refreshed", datetime.now().isoformat())
        return ids
    return json.loads(cached) if cached else []


def ensure_dosing(batch_ids: list[float]) -> None:
    """Make sure batch_dosing covers the given batches (production batches of a
    window). Missing ones are fetched from the source in batchId-range chunks."""
    if not batch_ids:
        return
    c = store.db()
    have = {
        row["batch_id"]
        for row in c.execute(
            "SELECT batch_id FROM batch_dosing WHERE batch_id BETWEEN ? AND ?",
            (min(batch_ids), max(batch_ids)),
        )
    }
    missing = sorted(b for b in batch_ids if b not in have)
    if not missing:
        return
    materials = get_material_ids()
    if not materials:
        return
    span = settings.dosing_chunk_batches
    i = 0
    while i < len(missing):
        lo = missing[i]
        # grow the chunk while it stays within `span` whole batch numbers
        j = i
        while j + 1 < len(missing) and missing[j + 1] - lo <= span:
            j += 1
        hi = missing[j]
        rows = source_db.fetch_dosing_aggregates(materials, lo, hi)
        store.upsert_batch_dosing(rows)
        got = {float(r[0]) for r in rows}
        store.mark_dosing_empty([b for b in missing[i : j + 1] if b not in got])
        i = j + 1


def sync_once() -> None:
    with _sync_lock:
        try:
            # alarms BEFORE batches: a batch completion ends a stop, and its
            # labelling alarms must already be present when it appears
            n_a = _sync_alarms()
            n_b = _sync_batches()
            _refresh_alarm_defs_if_due()
            status["source_ok"] = True
            status["last_error"] = None
            status["last_sync"] = datetime.now().isoformat(timespec="seconds")
            if n_b or n_a:
                log.info("sync: +%d batches, +%d alarms", n_b, n_a)
        except Exception as exc:  # keep serving stale data if the plant PC is down
            status["source_ok"] = False
            status["last_error"] = str(exc)
            log.warning("sync failed: %s", exc)
        finally:
            c = store.db()
            status["batches"] = c.execute("SELECT COUNT(*) FROM batches").fetchone()[0]
            status["alarms"] = c.execute("SELECT COUNT(*) FROM alarms").fetchone()[0]
            status["initial_sync_done"] = status["batches"] > 0 and status["alarms"] > 0


def _loop() -> None:
    while True:
        sync_once()
        time.sleep(settings.sync_interval_sec)


def start_background_sync() -> None:
    if status["started"]:
        return
    status["started"] = True
    threading.Thread(target=_loop, name="oee-sync", daemon=True).start()
