# Kazi Feed OEE Dashboard

OEE (availability / performance / quality) dashboard for Kazi Feed's mixing
line, reading the live **VSCADA_3** SQL Server of the plant's batching SCADA.
Modeled on the client mockup in `client_given_files/Dashboard.odg`.

## Architecture

```
SQL Server 2012 Express (plant PC, port 1433, DB VSCADA_3, SCADA — READ ONLY)
        │  incremental sync (new rows by id) + lazy dosing aggregates
        ▼
backend/data/local.db   (SQLite mirror — all analytics run here)
        ▼
backend/  FastAPI  (port 8000, serves /api/* AND frontend/dist at /)
        ▼
frontend/ React + Vite + TypeScript + Recharts
```

**Why a mirror:** the source is SQL Server 2012 Express on old hardware; scans
of the 4.1M-row `[Dosing Report]` time out. The backend syncs `FinishedBatch`
and `Alarm` incrementally (`WHERE id > last`, every 45 s) and fetches per-batch
dosing aggregates lazily for whatever window is viewed, cached forever (past
batches never change). First-ever startup pulls full history (~45 s).

## Run

```bash
# backend (creates/updates backend/data/local.db on first run)
cd backend
uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000

# frontend dev (proxies /api to :8000)
cd frontend && npm install && npm run dev

# production: npm run build  → FastAPI serves frontend/dist at /
```

## Source database — hard-won facts (do not rediscover these)

- **Connection**: pymssql with `tds_version="7.0"` is MANDATORY. TDS 7.1–7.4
  fail against this unpatched SQL 2012 RTM (TLS handshake). Credentials live
  ONLY in `backend/config.json` and `.mcp.json` — both gitignored; this repo is
  public, so never inline host/user/password anywhere else.
- `FinishedBatch` (142K+ rows, live): one row per completed ~3 t mixer batch.
  `dateTime` = completion only (no start time). `batchId` numeric(10,2) =
  `scheduleId.batchNo`. `Status` is ALWAYS 'Mixing Complete' — no failures
  recorded, ever. Contains "Plant Flushing"/"Test" pseudo-recipes (filtered
  via `non_production_patterns`).
- `[Dosing Report]` (4.1M rows, live): per-ingredient setQty/actQty (kg),
  `scaleHand` 'S'/'H' (space-padded nchar). **NO timestamp column** — time
  comes only via batchId. Only index: (materialId, batchId, id). Queries MUST
  be shaped `WHERE materialId IN (...) AND batchId BETWEEN lo AND hi`
  (~0.25 s/day); anything else scans and times out.
- `Alarm` (577K+ rows, live): `occur` is reliable; **`reset` is overwritten
  globally per code** (verified: 42K rows of one code share a single reset
  value) and `ack` is 84% NULL → **per-alarm durations are impossible**.
  Alarms give frequency + occurrence times only. Codes 1397/1398 (40% of
  rows) have blank messages and no AlarmSetup entry.
- `AlarmSetup`: maps code→message. **Never SELECT its `image` column**
  (219 KB blob per row — kills the connection).
- `Demand` / `Schedule` / `BATCHMON`: live snapshots; completed rows are
  DELETED, no timestamps → current-status widgets only, never history.
- `ADISSEO_Actual`: additive doses, but `Time` stores 1900-01-01 + time-of-day
  (no date) — unusable for timelines; not used.
- Not in the DB at all: shift definitions, reject/bad production, operator
  stop reasons, break calendar, batch start times, per-operator identity.
  The `user` table has plaintext passwords (flagged to client).
- Timezone: all DB datetimes are naive plant-local time. The backend keeps
  them naive end-to-end; the frontend formats the strings textually and never
  converts through `Date` timezone logic.

## OEE model (backend/app/analytics.py)

The SCADA has no downtime or quality records, so the model is inferential —
all parameters in `backend/app/config.py`, overridable via `backend/config.json`:

- **Stops**: gap between consecutive batch completions > `stop_threshold_min`
  (20) ⇒ stop of (gap − ideal_cycle), labeled by the alarms that occurred
  inside it; no alarms ⇒ "No reason recorded" (mockup's silver).
- **Availability** = run / planned (planned = window − configured breaks).
- **Performance** = batches × `ideal_cycle_min` / run time.
  `ideal_cycle_min` = 7.0 (p25 of 90 days of real cycles ≈ 6.7 min).
- **Quality** = dosing accuracy 1 − Σ|act−set|/Σset — a PROXY (no reject data
  exists). "Good batch" = deviation ≤ `dosing_tolerance_pct` (0.3 ≈ p90).
  Keep the proxy labeled as such in any UI copy.
- **Shifts** A/B/C 06–14–22–06 are ASSUMPTIONS awaiting client confirmation —
  edit `config.json` when confirmed. Planned breaks default to none.

## Repo layout

- `backend/app/` — `config.py` (settings), `source_db.py` (pymssql, query
  shapes), `store.py` (SQLite schema/writers), `sync.py` (incremental sync +
  lazy dosing backfill), `analytics.py` (OEE math), `main.py` (routes).
- `frontend/src/` — `App.tsx` (filters + layout, tab in location hash),
  `components/` one file per mockup zone (OeePanel, TimelineStrip, SkuPanel,
  WaterfallPanel, LossPanel, LossTable, ReportView), `theme.ts` (chart palette
  + explicit light/dark toggle — LIGHT is the default, persisted in
  localStorage `oee-theme`, applied via `data-theme` on `<html>`),
  `info.ts` + `components/InfoDot.tsx` (the "i" popover on every card, showing
  the client's own requirement text transcribed from
  `client_given_files/Dashboard.odg` plus how we compute it here — keep
  `info.ts` in sync if analytics semantics change).
- **Input tab (`components/InputView.tsx`, `reasons.ts`, `shifts.ts`)** —
  operator downtime-reason entry. FRONTEND-ONLY PREVIEW by design: entries live
  in localStorage (`oee-downtime-reasons`) until the client approves the flow;
  then build the real table + API and feed the dashboard's silver "no reason"
  stops. Stops come from `/api/losses/table` (UNCLIPPED start/end) and entries
  are keyed by that true start — NOT by `/api/timeline` segment starts, which
  are clipped to the window and therefore change with the date preset. The
  strip is matched to stops by overlap. Multi-tab safe (re-reads storage before
  each write + `storage` listener).
  `reasons.ts` CATALOG mirrors the mockup's Loss → Category → Sub-category →
  Site Reason columns. Dashboard/Report tabs deliberately ignore these entries
  (they show DB truth only). `TimelineStrip` gained optional
  focus/overrides/selectedKey/onSelect props — omit them and it behaves as before.
- API surface: `/api/summary`, `/api/oee/hourly`, `/api/skus`, `/api/speed`,
  `/api/timeline`, `/api/waterfall`, `/api/losses/{pareto,hourly,table}`,
  `/api/report`, `/api/live`, `/api/filters`, `/api/sync/{status,refresh}`.
  Window params: `start`/`end` (`YYYY-MM-DD`, end-inclusive), `shift`,
  `recipes` (pipe-separated).

## Gotchas

- Recharts `dataKey` treats dots as nested paths; recipe names contain dots
  ("HY-004.5 …") — use function dataKeys for recipe-keyed series (see
  SkuPanel.tsx).
- Chart animations are disabled everywhere (`isAnimationActive={false}`) —
  the dashboard polls and replayed animations flash.
- `backend/data/local.db` is a cache; deleting it just triggers a full
  re-sync on next startup.
- The known blank-msg alarm codes surface as "Alarm code 1398" etc. — ask the
  vendor (IAEC) what 1397/1398 are; they're 40% of all alarm rows.

## Known limitations (by data, not by code)

True reject counts, per-alarm durations, operator reasons and note capture
need new data entry the SCADA doesn't do today. The mockup's
reason-code workflow would need a small write-path app + new tables — out of
scope for the read-only dashboard.
