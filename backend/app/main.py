"""Kazi Feed OEE dashboard API.

Run:  uvicorn app.main:app --host 0.0.0.0 --port 8000   (from backend/)
Serves the built frontend from ../frontend/dist when present.
"""
from __future__ import annotations

import logging
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from . import analytics, source_db, store, sync
from .config import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")

ISO = store.ISO


@asynccontextmanager
async def lifespan(app: FastAPI):
    store.db()
    sync.start_background_sync()
    yield


app = FastAPI(title="Kazi Feed OEE API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)


# ------------------------------------------------------------------ helpers

def _parse_window(start: str | None, end: str | None) -> tuple[datetime, datetime]:
    """Accept 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM[:SS]'. Defaults: today."""
    now = datetime.now()

    def parse(v: str, end_of_day: bool) -> datetime:
        v = v.strip().replace("T", " ")
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
            try:
                return datetime.strptime(v, fmt)
            except ValueError:
                pass
        try:
            d = datetime.strptime(v, "%Y-%m-%d")
            return d + timedelta(days=1) if end_of_day else d
        except ValueError:
            raise HTTPException(422, f"bad datetime: {v!r}")

    ws = parse(start, False) if start else now.replace(hour=0, minute=0,
                                                       second=0, microsecond=0)
    we = parse(end, True) if end else ws + timedelta(days=1)
    if we <= ws:
        raise HTTPException(422, "end must be after start")
    if (we - ws) > timedelta(days=400):
        raise HTTPException(422, "window too large (max 400 days)")
    return ws, we


def _recipes(recipes: str | None) -> list[str] | None:
    if not recipes:
        return None
    vals = [r.strip() for r in recipes.split("|") if r.strip()]
    return vals or None


# tiny TTL cache for the live endpoint's direct source queries.
# Refresh is guarded by a non-blocking lock: exactly one request performs the
# (possibly slow) SQL Server fetch; everyone else serves the cached snapshot.
_live_cache: dict = {"t": 0.0, "demand": None, "batchmon": None, "err": None}
_live_lock = threading.Lock()


# ------------------------------------------------------------------ meta

@app.get("/api/health")
def health():
    return {"ok": True, "time": datetime.now().strftime(ISO)}


@app.get("/api/sync/status")
def sync_status():
    return sync.status


@app.post("/api/sync/refresh")
def sync_refresh():
    sync.sync_once()
    return sync.status


@app.get("/api/filters")
def filters():
    c = store.db()
    bounds = c.execute("SELECT MIN(dt) AS lo, MAX(dt) AS hi FROM batches").fetchone()
    recipes = [
        {"name": r["recipe_name"], "batches": r["n"], "last": r["last"]}
        for r in c.execute(
            "SELECT recipe_name, COUNT(*) AS n, MAX(dt) AS last FROM batches "
            "WHERE is_production=1 AND recipe_name IS NOT NULL "
            "GROUP BY recipe_name ORDER BY MAX(dt) DESC"
        )
    ]
    return {
        "date_min": bounds["lo"], "date_max": bounds["hi"],
        "recipes": recipes,
        "shifts": [{"name": s.name, "start": s.start, "end": s.end}
                   for s in settings.shifts],
        "planned_breaks": [{"label": b.label, "start": b.start, "end": b.end}
                           for b in settings.planned_breaks],
        "model": {
            "ideal_cycle_min": settings.ideal_cycle_min,
            "stop_threshold_min": settings.stop_threshold_min,
            "dosing_tolerance_pct": settings.dosing_tolerance_pct,
        },
    }


# ------------------------------------------------------------------ analytics

@app.get("/api/summary")
def summary(start: str | None = None, end: str | None = None,
            shift: str | None = None, recipes: str | None = None):
    ws, we = _parse_window(start, end)
    return analytics.compute_summary(ws, we, shift, _recipes(recipes))


@app.get("/api/oee/hourly")
def oee_hourly(start: str | None = None, end: str | None = None,
               shift: str | None = None, recipes: str | None = None):
    ws, we = _parse_window(start, end)
    return analytics.compute_hourly_apq(ws, we, shift, _recipes(recipes))


@app.get("/api/skus")
def skus(start: str | None = None, end: str | None = None,
         shift: str | None = None):
    ws, we = _parse_window(start, end)
    return analytics.compute_skus(ws, we, shift)


@app.get("/api/speed")
def speed(start: str | None = None, end: str | None = None,
          shift: str | None = None):
    ws, we = _parse_window(start, end)
    return analytics.compute_speed(ws, we, shift)


@app.get("/api/timeline")
def timeline(start: str | None = None, end: str | None = None):
    ws, we = _parse_window(start, end)
    return analytics.compute_timeline(ws, we)


@app.get("/api/waterfall")
def waterfall(start: str | None = None, end: str | None = None,
              shift: str | None = None, recipes: str | None = None):
    ws, we = _parse_window(start, end)
    return analytics.compute_waterfall(ws, we, shift, _recipes(recipes))


@app.get("/api/losses/pareto")
def losses_pareto(start: str | None = None, end: str | None = None,
                  mode: str = Query("loss", pattern="^(loss|category|equipment|alarms)$")):
    ws, we = _parse_window(start, end)
    if mode == "alarms":
        return analytics.compute_alarm_pareto(ws, we)
    return analytics.compute_pareto(ws, we, mode)


@app.get("/api/losses/hourly")
def losses_hourly(key: str, start: str | None = None, end: str | None = None,
                  mode: str = Query("loss", pattern="^(loss|category|equipment)$")):
    ws, we = _parse_window(start, end)
    return analytics.compute_loss_hourly(ws, we, mode, key)


@app.get("/api/losses/table")
def losses_table(start: str | None = None, end: str | None = None,
                 search: str | None = None,
                 page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=500)):
    ws, we = _parse_window(start, end)
    return analytics.loss_table(ws, we, search, page, page_size)


@app.get("/api/report")
def report(start: str | None = None, end: str | None = None):
    ws, we = _parse_window(start, end)
    if (we - ws) > timedelta(days=95):
        raise HTTPException(422, "report window too large (max 95 days)")
    return analytics.compute_report(ws, we)


# ------------------------------------------------------------------ live

@app.get("/api/live")
def live():
    now = datetime.now()
    c = store.db()
    last = c.execute(
        "SELECT dt, recipe_name, batch_id FROM batches ORDER BY dt DESC LIMIT 1"
    ).fetchone()
    minutes_since = None
    state = "unknown"
    if last:
        minutes_since = round(
            (now - datetime.strptime(last["dt"], ISO)).total_seconds() / 60.0, 1)
        state = "running" if minutes_since <= settings.stop_threshold_min else "stopped"

    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    t = c.execute(
        "SELECT COUNT(*) AS n FROM batches WHERE dt >= ? AND is_production=1",
        (today.strftime(ISO),),
    ).fetchone()

    if time.time() - _live_cache["t"] > 15 and _live_lock.acquire(blocking=False):
        try:
            _live_cache["t"] = time.time()  # stamp BEFORE the slow fetch
            demand = [
                {"id": r[0], "recipe_id": r[1], "recipe": r[2],
                 "batch_quantity": r[3],
                 "total": float(r[4]) if r[4] is not None else None,
                 "finished": float(r[5]) if r[5] is not None else None}
                for r in source_db.fetch_demand()
            ]
            batchmon = [
                {"location": r[0], "schedule_id": r[1], "current_batch": r[2],
                 "total_batches": r[3]}
                for r in source_db.fetch_batchmon() if r[1]
            ]
            _live_cache.update(demand=demand, batchmon=batchmon, err=None)
        except Exception as exc:
            _live_cache["err"] = str(exc)
        finally:
            _live_lock.release()

    defs = analytics._alarm_defs()
    recent_alarms = [
        {"occur": r["occur"],
         "msg": analytics._resolve_msg(r["msg"], r["code"], defs),
         "code": r["code"]}
        for r in c.execute("SELECT code, msg, occur FROM alarms "
                           "ORDER BY occur DESC LIMIT 10")
    ]
    return {
        "now": now.strftime(ISO),
        "state": state,
        "last_batch": dict(last) if last else None,
        "minutes_since_last_batch": minutes_since,
        "batches_today": t["n"],
        "demand": _live_cache["demand"],
        "batchmon": _live_cache["batchmon"],
        "live_error": _live_cache["err"],
        "recent_alarms": recent_alarms,
        "sync": {k: v for k, v in sync.status.items() if k != "started"},
    }


# ------------------------------------------------------------------ frontend

DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if DIST.exists():
    app.mount("/", StaticFiles(directory=str(DIST), html=True), name="frontend")
