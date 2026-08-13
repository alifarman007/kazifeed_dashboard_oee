# Kazi Feed — OEE Dashboard

A real-time **OEE (Overall Equipment Effectiveness)** dashboard for Kazi Feed's feed-mill
mixing line, built directly on the plant's existing **VSCADA** batching system — no new
PLC tags, no changes to the SCADA, read-only access to its SQL Server.

It answers the three questions a mill manager actually asks: *how much did we make, how
much time did we lose, and why?* — per shift, per SKU, per hour, live.

![Dashboard](docs/dashboard-light.png)

<details>
<summary>Dark theme &amp; the reporting page (click to expand)</summary>

![Dashboard, dark theme](docs/dashboard-dark.png)
![Comprehensive report](docs/report-light.png)

</details>

---

## Contents

- [What it shows](#what-it-shows)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [The OEE model](#the-oee-model)
- [API reference](#api-reference)
- [Data limitations (important)](#data-limitations-important)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)

---

## What it shows

The layout follows the client's requirement drawing (`client_given_files/Dashboard.odg`).
Every card carries an **ⓘ button** that shows that section's original requirement text
alongside a plain-English note on how the figure is computed from the plant's data.

**Dashboard tab**

| Section | Content |
|---|---|
| **Filters** | Daily / monthly / quarterly / yearly aggregation, quick ranges (today, last 7 / 15 / 30 days, this month / quarter / year, custom), shift and multi-SKU filters, alarm bell with recent SCADA alarms |
| **Live strip** | Mixer running/stopped, last batch and how long ago, batches today, live order progress from the SCADA `Demand` table, SCADA link health |
| **OEE** | Donut gauge plus Availability / Performance / Quality bars — click a bar to switch the hourly bar chart beside it to that metric |
| **Shift timeline** | Colour-banded strip of the whole period: green = running, red = downtime with a recorded alarm, yellow = planned break, silver = stopped with no reason recorded |
| **SKU production** | Per-SKU batches, tonnes, in-/out-of-tolerance counts and median cycle time; side-by-side SKU comparison bars; production-speed step lines per SKU |
| **Time accounting** | Waterfall from total time → planned → run → net run → fully productive, with each loss tail (schedule, availability, performance, quality) labelled and timed |
| **Loss analysis** | Ranked loss bars (all losses / by category / by equipment / raw alarm counts) — click any bar to see that loss's hour-by-hour profile |
| **Loss detail** | Searchable, paginated table of every stop: reason code, loss class, category, equipment, site reason, start, end, duration — exportable to CSV for the whole selected window |

**Report tab** — period summary tiles, OEE trend by day, daily production vs downtime,
shift comparison table, a true **Pareto** (loss shares with a cumulative % line),
by-shift trend small multiples for OEE/A/P/Q, the time-accounting waterfall, and a
per-SKU summary.

Light theme is the default; a toggle in the header switches to dark and the choice is
remembered.

---

## How it works

```
┌──────────────────────────────────────────────────────────────┐
│  Plant PC  ·  SQL Server 2012 Express  ·  database VSCADA_3   │  READ ONLY
│  FinishedBatch · Dosing Report · Alarm · Recipe · Demand      │
└───────────────────────────┬──────────────────────────────────┘
                            │  incremental pull (new rows by id, every 45 s)
                            │  + lazy per-batch dosing aggregates
                            ▼
┌──────────────────────────────────────────────────────────────┐
│  backend/data/local.db  ·  SQLite mirror (WAL)                │
│  all OEE analytics run here — the plant server is never       │
│  asked to scan its 4.1-million-row dosing table               │
└───────────────────────────┬──────────────────────────────────┘
                            ▼
┌──────────────────────────────────────────────────────────────┐
│  FastAPI  (port 8000)  — /api/* and the built frontend        │
└───────────────────────────┬──────────────────────────────────┘
                            ▼
┌──────────────────────────────────────────────────────────────┐
│  React + TypeScript + Vite + Recharts                         │
└──────────────────────────────────────────────────────────────┘
```

**Why the mirror?** The source is SQL Server 2012 Express on ageing plant hardware. Its
`[Dosing Report]` table holds ~4.1 M rows with a single usable index, and any unshaped
query against it times out. The backend therefore keeps a local append-only copy of the
immutable event history (batches and alarms) and pulls dosing aggregates only for the
window being viewed, caching them permanently — past batches never change. The first
start-up pulls the full history (~140 k batches, ~580 k alarms) in well under a minute;
after that each cycle moves only new rows, and the dashboard stays responsive even if the
plant PC goes offline.

---

## Quick start

**Requirements:** Python 3.12+, Node 20+, network access to the plant SQL Server.

### 1. Backend

```bash
cd backend
cp config.example.json config.json     # then edit: host, user, password
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
```

On first run it creates `backend/data/local.db` and performs the initial sync. Watch
progress at <http://localhost:8000/api/sync/status>.

### 2. Frontend

```bash
cd frontend
npm install
npm run build          # production: FastAPI then serves it at http://localhost:8000/
# or
npm run dev            # development on :5173, proxies /api to :8000
```

Open <http://localhost:8000/>.

> Credentials are **not** stored in the repository. Supply them in `backend/config.json`
> (git-ignored) or via the `OEE_MSSQL_HOST` / `OEE_MSSQL_USER` / `OEE_MSSQL_PASSWORD` /
> `OEE_MSSQL_DB` environment variables.

---

## Configuration

Everything the SCADA does **not** record lives in `backend/config.json`
(see `backend/config.example.json`):

| Key | Default | Meaning |
|---|---|---|
| `mssql_host` / `mssql_port` / `mssql_user` / `mssql_password` / `mssql_database` | — | Source SQL Server connection |
| `ideal_cycle_min` | `7.0` | Best-demonstrated mixer cycle in minutes; the Performance benchmark. Derived from the 25th percentile of 90 days of real cycles (≈6.7 min) |
| `stop_threshold_min` | `20.0` | A gap between batch completions longer than this counts as a stop |
| `dosing_tolerance_pct` | `0.3` | A batch is "in tolerance" when its total dosing deviation stays within this (≈ the 90th percentile of observed deviation) |
| `alarm_lookback_min` | `2.0` | Alarms this many minutes before a stop still count as explaining it |
| `shifts` | A 06–14, B 14–22, C 22–06 | **Assumption pending confirmation from the plant.** A shift whose end time is earlier than its start crosses midnight |
| `planned_breaks` | `[]` | Meal/prayer/maintenance windows; excluded from planned production time and reported as Schedule Loss |
| `sync_interval_sec` | `45` | Polling interval against the source database |

Changes take effect on backend restart.

---

## The OEE model

The SCADA stores **no downtime records and no reject records**, so the model is
inferential and deliberately explicit about it:

| Metric | How it is derived |
|---|---|
| **Availability** | `run ÷ planned`. The line is considered running whenever batches complete at the normal cadence; a gap beyond `stop_threshold_min` becomes a stop of *(gap − ideal cycle)*. Planned time excludes configured breaks |
| **Performance** | `batches × ideal_cycle_min ÷ run time`. Under an SKU filter it is measured against those batches' own cycle time, so filtering never distorts the number |
| **Quality** | **Dosing accuracy**: `1 − Σ|actual − target| ÷ Σ target` across every ingredient of every batch. This is a *proxy* — the plant records no rejects or rework — and is labelled as such throughout the UI |
| **OEE** | `Availability × Performance × Quality` |
| **Stop reasons** | Each stop is labelled with the alarm that fired most often during it (equipment tag + fault type, e.g. `D05-1 OPEN/CLOSE PROBLEM`). Stops with no alarm are reported honestly as *"No reason recorded"* |

---

## API reference

All endpoints accept `start` and `end` (`YYYY-MM-DD`, end-inclusive); most also accept
`shift` and `recipes` (pipe-separated SKU names).

| Endpoint | Returns |
|---|---|
| `GET /api/summary` | OEE, A/P/Q, batches, tonnes, and the full time breakdown |
| `GET /api/oee/hourly` | A/P/Q/OEE per hour (per day for long windows) |
| `GET /api/skus` | Per-SKU batches, tonnes, tolerance counts, median cycle |
| `GET /api/speed` | Production speed per SKU over time |
| `GET /api/timeline` | Running / downtime / planned / no-reason segments |
| `GET /api/waterfall` | Time-accounting steps with their loss tails |
| `GET /api/losses/pareto` | Ranked losses — `mode=loss\|category\|equipment\|alarms` |
| `GET /api/losses/hourly` | Hourly profile of one selected loss |
| `GET /api/losses/table` | Paginated stop list — `page`, `page_size`, `search` |
| `GET /api/report` | Everything the report page needs in one call |
| `GET /api/live` | Mixer state, last batch, order progress, recent alarms, sync health |
| `GET /api/filters` | Available SKUs, date bounds, configured shifts and model parameters |
| `GET /api/sync/status` · `POST /api/sync/refresh` | Mirror status / force a sync cycle |

Interactive docs: <http://localhost:8000/docs>.

---

## Data limitations (important)

These are limits of the source data, not of the code. They are surfaced in the UI rather
than hidden:

- **No reject/rework data.** Every batch in `FinishedBatch` ends with status
  `Mixing Complete`; there is no failure state anywhere. Quality is therefore a dosing
  accuracy proxy, and "good vs bad" means in- vs out-of-tolerance.
- **No per-alarm durations.** The SCADA overwrites an alarm's `reset` timestamp across
  *all* historical rows of that alarm code, and 84 % of alarms are never acknowledged.
  Alarms can tell you *how often* and *when*, never *how long* — so stop durations come
  from batch gaps and alarms only supply the label.
- **No operator stop reasons or notes.** Capturing them needs a small data-entry app and
  new tables; the current SCADA has no write path for it.
- **No shift or holiday calendar.** Supplied through `config.json`.
- **No batch start times.** Only completion timestamps exist.
- **~40 % of alarm rows have blank messages** (codes 1397/1398 are undefined in the SCADA's
  own alarm dictionary) and appear as `Alarm code 1398`. Worth raising with the SCADA
  vendor, since one of them currently tops the loss Pareto.

---

## Project structure

```
backend/
  app/
    config.py       settings, shift/break calendar, model parameters
    source_db.py    read-only SQL Server access (query shapes that stay fast)
    store.py        SQLite mirror: schema, writers, per-thread connections
    sync.py         incremental sync + lazy dosing backfill
    analytics.py    the OEE maths (stops, waterfall, Pareto, timeline, report)
    main.py         FastAPI routes; also serves the built frontend
  config.example.json
frontend/
  src/
    App.tsx         layout, filters, polling, theme toggle
    components/     one file per dashboard section
    info.ts         the ⓘ requirement texts (from the client's drawing)
    theme.ts        chart palette, light + dark
docs/               screenshots used by this README
client_given_files/ the client's original requirement drawings
CLAUDE.md           engineering notes: DB realities, model rationale, gotchas
```

---

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Adaptive Server connection failed` | The plant's SQL Server 2012 RTM only completes a **TDS 7.0** handshake; the backend already pins this. Check host/credentials and that TCP 1433 is reachable |
| Dashboard shows "SCADA link down" | The plant PC is unreachable. Historical views keep working from the mirror; live order progress pauses until it returns |
| Numbers look wrong after changing settings | Restart the backend — `config.json` is read at start-up |
| Want a clean re-sync | Stop the backend, delete `backend/data/local.db`, start again |
| Availability seems low | Check `stop_threshold_min` and, if the mill has scheduled breaks, add them to `planned_breaks` so they stop counting as unplanned downtime |

---

## Notes

Read-only by design: the dashboard never writes to `VSCADA_3`.

Engineering detail — why each query is shaped the way it is, what each source table
actually contains, and which model choices were calibrated against real data — is in
[`CLAUDE.md`](CLAUDE.md).
