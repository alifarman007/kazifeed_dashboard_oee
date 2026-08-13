"""OEE analytics computed over the SQLite mirror.

Model (documented in CLAUDE.md, agreed limits of the VSCADA data):
  - The mixer line is RUNNING when batches complete at the normal cadence.
    A gap between consecutive batch completions longer than
    settings.stop_threshold_min is a STOP lasting (gap - ideal_cycle_min),
    placed at [prev_batch_end, next_batch_end - ideal_cycle].
  - Availability = run / planned          (planned = window - planned breaks)
  - Performance  = batches x ideal_cycle / run
  - Quality      = dosing accuracy: 1 - sum|act-set| / sum(set)  (a proxy —
    the plant records no rejects; every batch ends "Mixing Complete")
  - Stops are labelled by the alarms that occurred inside them; stops with
    no alarms are "No reason recorded" (the mockup's silver).
All timestamps are naive plant-local time.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, time as dtime, timedelta

from . import store, sync
from .config import settings

ISO = store.ISO
Interval = tuple[datetime, datetime]

MAX_DOSING_BACKFILL = 15000  # batches fetched from source per request, at most

CATEGORY_RULES = [
    ("OVERLOAD", "Overload"),
    ("HIGH LEVEL", "High Level"),
    ("OPEN/CLOSE", "Open/Close Problem"),
    ("UNDER SPEED", "Under Speed"),
    ("DISCHARGE", "Discharge"),
    ("WEIGHT", "Weighing"),
    ("ROUT", "Routing"),
    ("LEVEL", "Level"),
]


def _now() -> datetime:
    """Whole-second 'now' — DB timestamps are second-precision, and mixing
    microsecond precision in produces zero-length sliver segments."""
    return datetime.now().replace(microsecond=0)


def _parse(ts: str) -> datetime:
    return datetime.strptime(ts, ISO)


def _fmt(dt: datetime) -> str:
    return dt.strftime(ISO)


def _minutes(a: datetime, b: datetime) -> float:
    return max(0.0, (b - a).total_seconds() / 60.0)


# ------------------------------------------------------------------ intervals

def _daily_intervals(win_start: datetime, win_end: datetime,
                     start_hm: str, end_hm: str) -> list[Interval]:
    """Expand a daily HH:MM..HH:MM period (possibly crossing midnight) into
    concrete intervals intersected with the window."""
    sh, sm = map(int, start_hm.split(":"))
    eh, em = map(int, end_hm.split(":"))
    out: list[Interval] = []
    day = win_start.date() - timedelta(days=1)
    while day <= win_end.date():
        s = datetime.combine(day, dtime(sh, sm))
        e = datetime.combine(day, dtime(eh, em))
        if e <= s:
            e += timedelta(days=1)
        lo, hi = max(s, win_start), min(e, win_end)
        if lo < hi:
            out.append((lo, hi))
        day += timedelta(days=1)
    return out


def window_intervals(win_start: datetime, win_end: datetime,
                     shift: str | None) -> list[Interval]:
    if not shift:
        return [(win_start, win_end)] if win_start < win_end else []
    for s in settings.shifts:
        if s.name == shift:
            return _daily_intervals(win_start, win_end, s.start, s.end)
    return [(win_start, win_end)] if win_start < win_end else []


def break_intervals(win_start: datetime, win_end: datetime) -> list[Interval]:
    out: list[Interval] = []
    for b in settings.planned_breaks:
        out.extend(_daily_intervals(win_start, win_end, b.start, b.end))
    return sorted(out)


def _overlap_min(seg: Interval, intervals: list[Interval]) -> float:
    total = 0.0
    for lo, hi in intervals:
        s, e = max(seg[0], lo), min(seg[1], hi)
        if s < e:
            total += _minutes(s, e)
    return total


def _total_min(intervals: list[Interval]) -> float:
    return sum(_minutes(a, b) for a, b in intervals)


def _break_overlap(seg: Interval, breaks: list[Interval],
                   intervals: list[Interval]) -> float:
    """Minutes of `seg` that fall inside a planned break AND inside the
    window intervals — the part already excluded from planned time."""
    total = 0.0
    for b0, b1 in breaks:
        s, e = max(seg[0], b0), min(seg[1], b1)
        if s < e:
            total += _overlap_min((s, e), intervals)
    return total


# ------------------------------------------------------------------ stops

def _resolve_msg(msg: str | None, code: int | None,
                 defs: dict[int, str]) -> str:
    if msg:
        return msg
    if code is not None and defs.get(code):
        return defs[code]
    return f"Alarm code {code}" if code is not None else "Unknown alarm"


def _categorize(msg: str) -> str:
    up = msg.upper()
    for needle, cat in CATEGORY_RULES:
        if needle in up:
            return cat
    return "Other"


def _equipment(msg: str) -> str:
    tok = msg.split()[0] if msg.split() else ""
    if 2 <= len(tok) <= 8 and any(ch.isdigit() for ch in tok):
        return tok
    return "General"


def _alarm_defs() -> dict[int, str]:
    return {
        r["address"]: r["message"]
        for r in store.db().execute("SELECT address, message FROM alarm_defs")
    }


def detect_stops(win_start: datetime, win_end: datetime,
                 now: datetime | None = None) -> list[dict]:
    """All stops overlapping [win_start, win_end], with alarm labels."""
    now = now or _now()
    c = store.db()
    rows = c.execute(
        "SELECT dt FROM batches WHERE dt BETWEEN ? AND ? ORDER BY dt",
        (_fmt(win_start), _fmt(win_end)),
    ).fetchall()
    times = [_parse(r["dt"]) for r in rows]
    # sentinel batches just outside the window, however far away — a stop that
    # started days before the window must still be seen (a fixed pad hid long
    # shutdowns and reported 100% availability for dead days)
    prev = c.execute(
        "SELECT dt FROM batches WHERE dt < ? ORDER BY dt DESC LIMIT 1",
        (_fmt(win_start),),
    ).fetchone()
    nxt = c.execute(
        "SELECT dt FROM batches WHERE dt > ? ORDER BY dt ASC LIMIT 1",
        (_fmt(win_end),),
    ).fetchone()
    if prev:
        times.insert(0, _parse(prev["dt"]))
    if nxt:
        times.append(_parse(nxt["dt"]))

    ideal = timedelta(minutes=settings.ideal_cycle_min)
    threshold = settings.stop_threshold_min
    raw: list[Interval] = []
    for t0, t1 in zip(times, times[1:]):
        gap = _minutes(t0, t1)
        if gap > threshold:
            raw.append((t0, t1 - ideal))
    # ongoing stop: nothing produced since the last batch anywhere in history
    if times and not nxt and now > times[-1] and _minutes(times[-1], now) > threshold:
        raw.append((times[-1], now))

    defs = _alarm_defs()
    breaks = break_intervals(win_start, win_end)
    lookback = timedelta(minutes=settings.alarm_lookback_min)
    stops: list[dict] = []
    for s, e in raw:
        if e <= win_start or s >= win_end:
            continue
        dur = _minutes(s, e)
        planned_overlap = _overlap_min((s, e), breaks)
        alarms = store.db().execute(
            "SELECT code, msg FROM alarms WHERE occur BETWEEN ? AND ?",
            (_fmt(s - lookback), _fmt(e)),
        ).fetchall()
        counts: dict[str, int] = defaultdict(int)
        top_code = None
        for a in alarms:
            m = _resolve_msg(a["msg"], a["code"], defs)
            counts[m] += 1
        if counts:
            label = max(counts, key=lambda k: counts[k])
            for a in alarms:
                if _resolve_msg(a["msg"], a["code"], defs) == label:
                    top_code = a["code"]
                    break
            kind = "downtime"
        elif planned_overlap >= dur * 0.5:
            label, kind = "Planned break", "planned"
        else:
            label, kind = "No reason recorded", "noreason"
        if kind != "planned" and planned_overlap >= dur * 0.5 and not counts:
            kind = "planned"
        stops.append({
            "start": _fmt(s),
            "end": _fmt(e),
            "duration_min": round(dur, 1),
            "kind": kind,           # downtime | planned | noreason
            "label": label,
            "category": _categorize(label) if kind == "downtime" else (
                "Schedule Loss" if kind == "planned" else "Unclassified"),
            "equipment": _equipment(label) if kind == "downtime" else "—",
            "alarm_count": len(alarms),
            "alarm_code": top_code,
            "alarms_breakdown": sorted(
                ({"msg": k, "count": v} for k, v in counts.items()),
                key=lambda x: -x["count"])[:8],
            "ongoing": e >= now - timedelta(minutes=1),
        })
    return stops


# ------------------------------------------------------------------ dosing / quality

def _load_batches(win_start: datetime, win_end: datetime,
                  intervals: list[Interval], recipes: list[str] | None,
                  production_only: bool = True) -> list[dict]:
    c = store.db()
    sql = "SELECT * FROM batches WHERE dt >= ? AND dt < ?"
    params: list = [_fmt(win_start), _fmt(win_end)]
    if production_only:
        sql += " AND is_production=1"
    if recipes:
        sql += " AND recipe_name IN (%s)" % ",".join("?" * len(recipes))
        params.extend(recipes)
    sql += " ORDER BY dt"
    rows = [dict(r) for r in c.execute(sql, params)]
    # fast path only when the single interval IS the whole window —
    # a shift can legitimately reduce to one interval narrower than it
    if intervals == [(win_start, win_end)]:
        return rows
    out = []
    for r in rows:
        t = _parse(r["dt"])
        if any(lo <= t < hi for lo, hi in intervals):
            out.append(r)
    return out


def _attach_dosing(batches: list[dict]) -> dict:
    """Ensure dosing coverage for these batches and return quality figures."""
    ids = [b["batch_id"] for b in batches]
    missing_guard = ids[-MAX_DOSING_BACKFILL:] if len(ids) > MAX_DOSING_BACKFILL else ids
    try:
        sync.ensure_dosing(missing_guard)
        source_ok = True
    except Exception:
        source_ok = False  # serve whatever is cached
    if not ids:
        return {"set_kg": 0, "act_kg": 0, "abs_dev_kg": 0, "covered": 0,
                "good": 0, "bad": 0, "hand_lines": 0, "coverage": 1.0,
                "source_ok": source_ok, "per_batch": {}}
    c = store.db()
    per: dict[float, dict] = {}
    CH = 500
    for i in range(0, len(ids), CH):
        chunk = ids[i : i + CH]
        q = ",".join("?" * len(chunk))
        for r in c.execute(
            f"SELECT * FROM batch_dosing WHERE batch_id IN ({q})", chunk
        ):
            per[r["batch_id"]] = dict(r)
    set_kg = act_kg = dev_kg = 0.0
    good = bad = hand = covered = 0
    tol = settings.dosing_tolerance_pct / 100.0
    for b in batches:
        d = per.get(b["batch_id"])
        if not d or d["lines"] == 0:
            continue
        covered += 1
        set_kg += d["set_kg"]
        act_kg += d["act_kg"]
        dev_kg += d["abs_dev_kg"]
        hand += d["hand_lines"]
        if d["set_kg"] > 0 and d["abs_dev_kg"] / d["set_kg"] <= tol:
            good += 1
        else:
            bad += 1
    return {
        "set_kg": round(set_kg, 1), "act_kg": round(act_kg, 1),
        "abs_dev_kg": round(dev_kg, 2), "covered": covered,
        "good": good, "bad": bad, "hand_lines": hand,
        "coverage": round(covered / len(ids), 3) if ids else 1.0,
        "source_ok": source_ok, "per_batch": per,
    }


def _quality(dosing: dict) -> float | None:
    if dosing["set_kg"] <= 0:
        return None
    return max(0.0, 1.0 - dosing["abs_dev_kg"] / dosing["set_kg"])


# ------------------------------------------------------------------ OEE summary

def _performance(batches: list[dict], ideal_min: float, run_min: float,
                 filtered: bool) -> float | None:
    """Unfiltered: ideal output over line run time. With a recipe filter the
    line-wide run time would measure product-mix share, not speed — so credit
    only the filtered batches' own cycle time (gap capped at the stop
    threshold; unknown gaps credit one ideal cycle)."""
    if not filtered:
        return min(1.0, ideal_min / run_min) if run_min > 0 else None
    credit = 0.0
    for b in batches:
        g = b.get("gap_min")
        credit += min(g, settings.stop_threshold_min) if g is not None \
            else settings.ideal_cycle_min
    return min(1.0, ideal_min / credit) if credit > 0 else None


def compute_summary(win_start: datetime, win_end: datetime,
                    shift: str | None, recipes: list[str] | None) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    intervals = window_intervals(win_start, eff_end, shift)
    total_min = _total_min(intervals)
    breaks = break_intervals(win_start, eff_end)
    break_min = sum(_overlap_min(b, intervals) for b in breaks)
    planned_min = max(0.0, total_min - break_min)

    stops = detect_stops(win_start, eff_end, now)
    down_min = 0.0
    noreason_min = 0.0
    for s in stops:
        seg = (_parse(s["start"]), _parse(s["end"]))
        # count every stop's minutes, minus whatever falls inside a planned
        # break (that part is already excluded from planned_min) — no kind
        # branching, so a "planned" stop's unplanned tail still counts
        eff = max(0.0, _overlap_min(seg, intervals)
                  - _break_overlap(seg, breaks, intervals))
        if s["kind"] == "noreason":
            noreason_min += eff
        down_min += eff
    down_min = min(down_min, planned_min)
    run_min = max(0.0, planned_min - down_min)

    batches = _load_batches(win_start, eff_end, intervals, recipes)
    n = len(batches)
    ideal_min = n * settings.ideal_cycle_min
    availability = run_min / planned_min if planned_min > 0 else None
    performance = _performance(batches, ideal_min, run_min, bool(recipes))
    dosing = _attach_dosing(batches)
    quality = _quality(dosing)
    oee = None
    if None not in (availability, performance, quality):
        oee = availability * performance * quality

    return {
        "window": {"start": _fmt(win_start), "end": _fmt(win_end),
                   "effective_end": _fmt(eff_end), "shift": shift,
                   "recipes": recipes or []},
        "availability": _pct(availability),
        "performance": _pct(performance),
        "quality": _pct(quality),
        "oee": _pct(oee),
        "batches": n,
        "good_batches": dosing["good"],
        "bad_batches": dosing["bad"],
        "tonnes": round(dosing["act_kg"] / 1000.0, 2),
        "set_tonnes": round(dosing["set_kg"] / 1000.0, 2),
        "abs_dev_kg": dosing["abs_dev_kg"],
        "hand_lines": dosing["hand_lines"],
        "dosing_coverage": dosing["coverage"],
        "time": {
            "total_min": round(total_min, 1),
            "break_min": round(break_min, 1),
            "planned_min": round(planned_min, 1),
            "downtime_min": round(down_min, 1),
            "noreason_min": round(noreason_min, 1),
            "run_min": round(run_min, 1),
            "ideal_min": round(ideal_min, 1),
        },
        "source_ok": dosing["source_ok"],
    }


def _pct(x: float | None) -> float | None:
    return round(x * 100.0, 1) if x is not None else None


# ------------------------------------------------------------------ waterfall

def compute_waterfall(win_start: datetime, win_end: datetime,
                      shift: str | None, recipes: list[str] | None) -> dict:
    s = compute_summary(win_start, win_end, shift, recipes)
    t = s["time"]
    run = t["run_min"]
    ideal = min(t["ideal_min"], run)
    perf_loss = max(0.0, run - ideal)
    q = (s["quality"] or 100.0) / 100.0
    productive = ideal * q
    quality_loss = ideal - productive
    return {
        "window": s["window"],
        "steps": [
            {"key": "total", "label": "Total Time", "minutes": t["total_min"],
             "loss": None},
            {"key": "planned", "label": "Planned Production Time",
             "minutes": t["planned_min"],
             "loss": {"label": "Schedule Loss (planned breaks)",
                      "minutes": t["break_min"]}},
            {"key": "run", "label": "Run Time", "minutes": run,
             "loss": {"label": "Availability Loss (stops)",
                      "minutes": t["downtime_min"]}},
            {"key": "net", "label": "Net Run Time", "minutes": round(ideal, 1),
             "loss": {"label": "Performance Loss (slow cycles)",
                      "minutes": round(perf_loss, 1)}},
            {"key": "productive", "label": "Fully Productive Time",
             "minutes": round(productive, 1),
             "loss": {"label": "Quality Loss (dosing deviation)",
                      "minutes": round(quality_loss, 1)}},
        ],
        "note": ("Quality loss is a dosing-accuracy proxy; the plant records "
                 "no reject/rework data."),
    }


# ------------------------------------------------------------------ buckets

def _buckets(win_start: datetime, win_end: datetime) -> tuple[str, list[Interval]]:
    span_h = (win_end - win_start).total_seconds() / 3600.0
    step = timedelta(hours=1) if span_h <= 72 else timedelta(days=1)
    unit = "hour" if span_h <= 72 else "day"
    out = []
    cur = win_start
    while cur < win_end:
        out.append((cur, min(cur + step, win_end)))
        cur += step
    return unit, out


def compute_hourly_apq(win_start: datetime, win_end: datetime,
                       shift: str | None, recipes: list[str] | None) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    unit, buckets = _buckets(win_start, eff_end)
    stops = detect_stops(win_start, eff_end, now)
    stop_segs = [(_parse(s["start"]), _parse(s["end"]), s["kind"]) for s in stops]
    shift_iv = window_intervals(win_start, eff_end, shift)
    all_breaks = break_intervals(win_start, eff_end)
    batches = _load_batches(win_start, eff_end, shift_iv, recipes)
    dosing = _attach_dosing(batches)
    per_batch = dosing["per_batch"]

    by_bucket: list[dict] = []
    for lo, hi in buckets:
        iv = [(max(lo, a), min(hi, b)) for a, b in shift_iv
              if max(lo, a) < min(hi, b)]
        planned = _total_min(iv)
        if planned <= 0:
            continue
        br = sum(_overlap_min(b, iv) for b in all_breaks)
        planned = max(0.0, planned - br)
        # same accounting as compute_summary: every stop counts, minus its
        # break-time portion (already excluded from planned)
        down = sum(
            max(0.0, _overlap_min((s, e), iv)
                - _break_overlap((s, e), all_breaks, iv))
            for s, e, _k in stop_segs
        )
        down = min(down, planned)
        run = planned - down
        in_bucket = [b for b in batches if lo <= _parse(b["dt"]) < hi]
        n = len(in_bucket)
        ideal = n * settings.ideal_cycle_min
        set_kg = dev_kg = act_kg = 0.0
        for b in in_bucket:
            d = per_batch.get(b["batch_id"])
            if d and d["lines"] > 0:
                set_kg += d["set_kg"]
                dev_kg += d["abs_dev_kg"]
                act_kg += d["act_kg"]
        a = run / planned if planned > 0 else None
        if recipes:
            p = _performance(in_bucket, ideal, run, True)
        else:
            p = min(1.0, ideal / run) if run > 0 else (0.0 if planned > 0 else None)
        q = max(0.0, 1.0 - dev_kg / set_kg) if set_kg > 0 else None
        o = a * p * q if None not in (a, p, q) else None
        by_bucket.append({
            "bucket": _fmt(lo), "unit": unit,
            "availability": _pct(a), "performance": _pct(p),
            "quality": _pct(q), "oee": _pct(o),
            "batches": n, "tonnes": round(act_kg / 1000.0, 2),
            "downtime_min": round(down, 1),
        })
    return {"unit": unit, "buckets": by_bucket}


# ------------------------------------------------------------------ SKU views

def compute_skus(win_start: datetime, win_end: datetime,
                 shift: str | None) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    intervals = window_intervals(win_start, eff_end, shift)
    batches = _load_batches(win_start, eff_end, intervals, None)
    dosing = _attach_dosing(batches)
    per_batch = dosing["per_batch"]
    tol = settings.dosing_tolerance_pct / 100.0

    groups: dict[str, list[dict]] = defaultdict(list)
    for b in batches:
        groups[b["recipe_name"] or "(unnamed)"] .append(b)

    out = []
    for name, rows in groups.items():
        set_kg = act_kg = dev_kg = 0.0
        good = bad = 0
        cycles = []
        for b in rows:
            d = per_batch.get(b["batch_id"])
            if d and d["lines"] > 0:
                set_kg += d["set_kg"]
                act_kg += d["act_kg"]
                dev_kg += d["abs_dev_kg"]
                if d["set_kg"] > 0 and d["abs_dev_kg"] / d["set_kg"] <= tol:
                    good += 1
                else:
                    bad += 1
            if b["gap_min"] is not None and b["gap_min"] <= settings.stop_threshold_min:
                cycles.append(b["gap_min"])
        cycles.sort()
        median_cycle = cycles[len(cycles) // 2] if cycles else None
        accuracy = max(0.0, 1.0 - dev_kg / set_kg) if set_kg > 0 else None
        performance = (min(1.0, settings.ideal_cycle_min / median_cycle)
                       if median_cycle else None)
        out.append({
            "recipe": name,
            "batches": len(rows),
            "tonnes": round(act_kg / 1000.0, 2),
            "set_tonnes": round(set_kg / 1000.0, 2),
            "good_batches": good,
            "bad_batches": bad,
            "accuracy": _pct(accuracy),
            "performance": _pct(performance),
            "median_cycle_min": round(median_cycle, 1) if median_cycle else None,
            "last_batch": rows[-1]["dt"],
        })
    out.sort(key=lambda x: -x["tonnes"])
    return {"skus": out, "ideal_cycle_min": settings.ideal_cycle_min,
            "dosing_coverage": dosing["coverage"]}


def compute_speed(win_start: datetime, win_end: datetime,
                  shift: str | None) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    unit, buckets = _buckets(win_start, eff_end)
    intervals = window_intervals(win_start, eff_end, shift)
    batches = _load_batches(win_start, eff_end, intervals, None)
    dosing = _attach_dosing(batches)
    per_batch = dosing["per_batch"]

    # top recipes by batch count get their own series, the rest fold into Other
    counts: dict[str, int] = defaultdict(int)
    for b in batches:
        counts[b["recipe_name"] or "(unnamed)"] += 1
    top = {k for k, _ in sorted(counts.items(), key=lambda x: -x[1])[:6]}

    series: list[dict] = []
    for lo, hi in buckets:
        row: dict = {"bucket": _fmt(lo)}
        tot_b = 0
        tot_t = 0.0
        for b in batches:
            t = _parse(b["dt"])
            if not (lo <= t < hi):
                continue
            name = b["recipe_name"] or "(unnamed)"
            key = name if name in top else "Other"
            d = per_batch.get(b["batch_id"])
            kg = d["act_kg"] if d and d["lines"] > 0 else 0.0
            row[key] = round(row.get(key, 0.0) + kg / 1000.0, 3)
            tot_b += 1
            tot_t += kg / 1000.0
        row["batches"] = tot_b
        row["tonnes"] = round(tot_t, 2)
        series.append(row)
    return {"unit": unit, "recipes": sorted(top), "series": series}


# ------------------------------------------------------------------ losses

def compute_pareto(win_start: datetime, win_end: datetime, mode: str) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    stops = detect_stops(win_start, eff_end, now)
    agg: dict[str, dict] = {}
    for s in stops:
        seg = (_parse(s["start"]), _parse(s["end"]))
        clipped = _overlap_min(seg, [(win_start, eff_end)])
        if clipped <= 0:
            continue
        if mode == "category":
            key = s["category"]
        elif mode == "equipment":
            key = s["equipment"]
        else:
            key = s["label"]
        a = agg.setdefault(key, {"key": key, "minutes": 0.0, "stops": 0,
                                 "alarms": 0, "kind": s["kind"]})
        a["minutes"] += clipped
        a["stops"] += 1
        a["alarms"] += s["alarm_count"]
    items = sorted(agg.values(), key=lambda x: -x["minutes"])
    for it in items:
        it["minutes"] = round(it["minutes"], 1)
    return {"mode": mode, "items": items}


def compute_alarm_pareto(win_start: datetime, win_end: datetime) -> dict:
    defs = _alarm_defs()
    rows = store.db().execute(
        "SELECT code, msg, COUNT(*) AS n FROM alarms "
        "WHERE occur BETWEEN ? AND ? GROUP BY code, msg ORDER BY n DESC LIMIT 25",
        (_fmt(win_start), _fmt(min(win_end, _now()))),
    ).fetchall()
    items = [
        {"key": _resolve_msg(r["msg"], r["code"], defs), "count": r["n"],
         "code": r["code"],
         "category": _categorize(_resolve_msg(r["msg"], r["code"], defs))}
        for r in rows
    ]
    return {"mode": "alarms", "items": items}


def compute_loss_hourly(win_start: datetime, win_end: datetime,
                        mode: str, key: str) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    unit, buckets = _buckets(win_start, eff_end)
    stops = detect_stops(win_start, eff_end, now)

    def match(s: dict) -> bool:
        if mode == "category":
            return s["category"] == key
        if mode == "equipment":
            return s["equipment"] == key
        return s["label"] == key

    segs = [(_parse(s["start"]), _parse(s["end"])) for s in stops if match(s)]
    out = []
    for lo, hi in buckets:
        m = sum(_overlap_min(seg, [(lo, hi)]) for seg in segs)
        out.append({"bucket": _fmt(lo), "minutes": round(m, 1)})
    return {"unit": unit, "key": key, "mode": mode, "buckets": out}


def loss_table(win_start: datetime, win_end: datetime, search: str | None,
               page: int, page_size: int) -> dict:
    now = _now()
    stops = detect_stops(win_start, min(win_end, now), now)
    if search:
        s_low = search.lower()
        stops = [s for s in stops if s_low in s["label"].lower()
                 or s_low in s["category"].lower()
                 or s_low in s["equipment"].lower()]
    stops.sort(key=lambda s: s["start"], reverse=True)
    total = len(stops)
    lo = (page - 1) * page_size
    rows = []
    for s in stops[lo : lo + page_size]:
        rows.append({
            "reason_code": s["alarm_code"],
            "loss": ("Availability Loss" if s["kind"] == "downtime" else
                     "Schedule Loss" if s["kind"] == "planned" else
                     "Unclassified Stop"),
            "category": s["category"],
            "equipment": s["equipment"],
            "site_reason": s["label"],
            "start": s["start"],
            "end": s["end"],
            "duration_min": s["duration_min"],
            "alarm_count": s["alarm_count"],
            "ongoing": s["ongoing"],
        })
    return {"total": total, "page": page, "page_size": page_size, "rows": rows}


# ------------------------------------------------------------------ timeline

def compute_timeline(win_start: datetime, win_end: datetime) -> dict:
    """Green/red/yellow/silver strip: running / downtime / planned / no reason."""
    now = _now()
    eff_end = min(win_end, now)
    stops = detect_stops(win_start, eff_end, now)
    segments: list[dict] = []
    cursor = win_start
    for s in sorted(stops, key=lambda x: x["start"]):
        a, b = max(_parse(s["start"]), win_start), min(_parse(s["end"]), eff_end)
        if b <= a:
            continue
        if a > cursor:
            segments.append({"start": _fmt(cursor), "end": _fmt(a),
                             "type": "running", "label": "Running"})
        segments.append({
            "start": _fmt(a), "end": _fmt(b),
            "type": {"downtime": "downtime", "planned": "planned",
                     "noreason": "noreason"}[s["kind"]],
            "label": s["label"],
            "alarm_count": s["alarm_count"],
        })
        cursor = max(cursor, b)
    if cursor < eff_end:
        segments.append({"start": _fmt(cursor), "end": _fmt(eff_end),
                         "type": "running", "label": "Running"})
    batch_marks = [
        {"dt": r["dt"], "recipe": r["recipe_name"]}
        for r in store.db().execute(
            "SELECT dt, recipe_name FROM batches WHERE dt BETWEEN ? AND ? ORDER BY dt",
            (_fmt(win_start), _fmt(eff_end)))
    ]
    return {"start": _fmt(win_start), "end": _fmt(eff_end),
            "segments": segments, "batches": batch_marks}


# ------------------------------------------------------------------ report

def compute_report(win_start: datetime, win_end: datetime) -> dict:
    now = _now()
    eff_end = min(win_end, now)
    days = []
    day = win_start
    while day < eff_end:
        nxt = min(day + timedelta(days=1), eff_end)
        s = compute_summary(day, nxt, None, None)
        days.append({"date": day.strftime("%Y-%m-%d"),
                     "availability": s["availability"],
                     "performance": s["performance"],
                     "quality": s["quality"], "oee": s["oee"],
                     "batches": s["batches"], "tonnes": s["tonnes"],
                     "downtime_min": s["time"]["downtime_min"]})
        day = nxt
    shifts = []
    for sh in settings.shifts:
        s = compute_summary(win_start, eff_end, sh.name, None)
        shifts.append({"shift": sh.name, "availability": s["availability"],
                       "performance": s["performance"], "quality": s["quality"],
                       "oee": s["oee"], "batches": s["batches"],
                       "tonnes": s["tonnes"],
                       "downtime_min": s["time"]["downtime_min"]})
    # per-day per-shift trend (the mockup's "OEE by shift" small multiples);
    # bounded to keep report latency sane
    daily_shifts = []
    if len(days) <= 45:
        day = win_start
        while day < eff_end:
            nxt = min(day + timedelta(days=1), eff_end)
            for sh in settings.shifts:
                s = compute_summary(day, nxt, sh.name, None)
                daily_shifts.append({
                    "date": day.strftime("%Y-%m-%d"), "shift": sh.name,
                    "availability": s["availability"],
                    "performance": s["performance"],
                    "quality": s["quality"], "oee": s["oee"]})
            day = nxt
    return {
        "summary": compute_summary(win_start, win_end, None, None),
        "waterfall": compute_waterfall(win_start, win_end, None, None),
        "daily": days,
        "shifts": shifts,
        "daily_shifts": daily_shifts,
        "pareto": compute_pareto(win_start, win_end, "loss"),
        "skus": compute_skus(win_start, win_end, None)["skus"][:12],
    }
