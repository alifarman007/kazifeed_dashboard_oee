"""Configuration for the Kazi Feed OEE dashboard backend.

Everything the VSCADA database does NOT define lives here: shift times,
ideal cycle time, stop-detection threshold, dosing tolerance and planned
breaks. Defaults can be overridden by backend/config.json (same keys).

NOTE: shift times and planned breaks are ASSUMPTIONS until Kazi Feed
confirms them — see CLAUDE.md.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
CONFIG_JSON = BASE_DIR / "config.json"
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(exist_ok=True)
SQLITE_PATH = DATA_DIR / "local.db"


@dataclass
class Shift:
    name: str
    start: str  # "HH:MM"
    end: str    # "HH:MM"  (end < start means the shift crosses midnight)


@dataclass
class PlannedBreak:
    label: str
    start: str  # "HH:MM"
    end: str    # "HH:MM"


@dataclass
class Settings:
    # --- source database (SQL Server 2012; TDS 7.0 is mandatory, see CLAUDE.md)
    # No real credentials here — this file is public. Supply them via
    # backend/config.json (gitignored, see config.example.json) or the
    # OEE_MSSQL_* environment variables.
    mssql_host: str = os.environ.get("OEE_MSSQL_HOST", "127.0.0.1")
    mssql_port: int = int(os.environ.get("OEE_MSSQL_PORT", "1433"))
    mssql_user: str = os.environ.get("OEE_MSSQL_USER", "")
    mssql_password: str = os.environ.get("OEE_MSSQL_PASSWORD", "")
    mssql_database: str = os.environ.get("OEE_MSSQL_DB", "VSCADA_3")
    mssql_tds_version: str = "7.0"

    # --- OEE model parameters (defaults derived from 90 days of live data,
    #     see CLAUDE.md "Model parameters")
    ideal_cycle_min: float = 7.0         # best-demonstrated mixer cycle (p25 = 6.7 min)
    stop_threshold_min: float = 20.0     # gap between batches beyond which the line counts as stopped
    dosing_tolerance_pct: float = 0.3    # batch is "good" if sum|act-set|/sum(set) <= this (p90 = 0.29%)
    alarm_lookback_min: float = 2.0      # alarms this many minutes before a stop still explain it

    # --- calendar (assumptions, override in config.json once confirmed)
    shifts: list[Shift] = field(default_factory=lambda: [
        Shift("Shift A", "06:00", "14:00"),
        Shift("Shift B", "14:00", "22:00"),
        Shift("Shift C", "22:00", "06:00"),
    ])
    planned_breaks: list[PlannedBreak] = field(default_factory=list)
    # e.g. [{"label": "Prayer/Meal", "start": "13:00", "end": "13:45"}]

    # --- classification
    non_production_patterns: list[str] = field(
        default_factory=lambda: ["flushing", "test", "cleaning"]
    )

    # --- sync behaviour
    sync_interval_sec: int = 45
    materials_refresh_hours: int = 24
    dosing_chunk_batches: int = 3000     # batchId span per dosing aggregate query


def _load() -> Settings:
    s = Settings()
    if CONFIG_JSON.exists():
        raw = json.loads(CONFIG_JSON.read_text())
        for key, value in raw.items():
            if key == "shifts":
                s.shifts = [Shift(**v) for v in value]
            elif key == "planned_breaks":
                s.planned_breaks = [PlannedBreak(**v) for v in value]
            elif hasattr(s, key):
                setattr(s, key, value)
    return s


settings = _load()
