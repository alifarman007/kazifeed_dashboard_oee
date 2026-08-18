import { useEffect, useMemo, useState } from 'react'
import type { LossRow, Timeline, TimelineSegment } from '../api'
import { qs } from '../api'
import { useFetch } from '../hooks'
import { dur, hm } from '../format'
import {
  CATALOG,
  CATEGORY_OPTIONS,
  LOSS_TYPES,
  SUB_OPTIONS,
  clearAll,
  deleteEntry,
  saveEntry,
  timelineTypeFor,
  useReasonEntries,
  useRecentReasons,
  type LossType,
  type ReasonEntry,
  type Suggestion,
} from '../reasons'
import TimelineStrip, { toMs, type Interval, type SegmentOverride } from './TimelineStrip'
import InfoDot from './InfoDot'

// "Input" tab — operator reason entry for downtime.
// FRONTEND-ONLY PREVIEW: entries live in this browser's localStorage.
//
// Source of truth for stops is /api/losses/table (UNCLIPPED start/end, so a
// stop's start is a stable key across date presets and the midnight rollover).
// The timeline strip shows window-CLIPPED segments; we translate between the
// two by overlap (one stop ↔ one segment).

const OTHER = '__other__'
const MAX_STOPS = 500 // backend page cap; the tab is meant for a day/shift at a time

/** Map an alarm message to a plausible loss classification for the
 * "alarm seen during this stop" suggestion chip. */
function suggestionFromAlarm(label: string): Suggestion {
  const up = label.toUpperCase()
  const sub = up.includes('OVERLOAD') || up.includes('TRIP')
    ? 'Electrical'
    : up.includes('OPEN/CLOSE') || up.includes('DISCHARGE') || up.includes('ROUT')
      ? 'Mechanical'
      : up.includes('HIGH LEVEL') || up.includes('LEVEL')
        ? 'Operational'
        : up.includes('WEIGHT') || up.includes('SCALE')
          ? 'Instrument'
          : 'Mechanical'
  return { reason: label, loss: 'Availability Loss', category: 'Unplanned Stop', sub }
}

const stopKind = (r: LossRow): 'downtime' | 'planned' | 'noreason' =>
  r.loss === 'Availability Loss' ? 'downtime' : r.loss === 'Schedule Loss' ? 'planned' : 'noreason'

export default function InputView({
  timeline,
  focus,
  start,
  end,
  poll,
  windowLabel,
}: {
  timeline: Timeline | null
  focus: Interval[]
  start: string
  end: string
  poll?: number
  windowLabel: string
}) {
  const entries = useReasonEntries()
  const recent = useRecentReasons()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [savedFlash, setSavedFlash] = useState<string | null>(null)

  // form state
  const [chip, setChip] = useState<string | null>(null) // reason text or OTHER
  const [custom, setCustom] = useState('')
  const [loss, setLoss] = useState<LossType>('Availability Loss')
  const [category, setCategory] = useState('Unplanned Stop')
  const [sub, setSub] = useState('Mechanical')
  const [note, setNote] = useState('')
  const [operator, setOperator] = useState('')

  // unclipped stops for the window (same detect_stops as the timeline)
  const { data: table } = useFetch<{ total: number; rows: LossRow[] }>(
    `/api/losses/table?${qs({ start, end }, { page: 1, page_size: MAX_STOPS })}`,
    poll,
  )
  const truncated = (table?.total ?? 0) > MAX_STOPS

  // stops in the current window (and shift focus), newest first
  const stops: LossRow[] = useMemo(() => {
    const rows = table?.rows ?? []
    const inFocus = (r: LossRow) =>
      focus.length === 0 || focus.some((f) => toMs(r.end) > toMs(f.start) && toMs(r.start) < toMs(f.end))
    return rows.filter(inFocus).sort((a, b) => (a.start < b.start ? 1 : -1))
  }, [table, focus])

  const selected = stops.find((s) => s.start === selectedKey) ?? null

  // stop (true start) ↔ timeline segment (clipped start) translation
  const { segStartOf, stopStartOf } = useMemo(() => {
    const segStartOf: Record<string, string> = {}
    const stopStartOf: Record<string, string> = {}
    const segs = (timeline?.segments ?? []).filter((s) => s.type !== 'running')
    for (const r of table?.rows ?? []) {
      const seg = segs.find((s) => s.start >= r.start && s.start < r.end)
      if (seg) {
        segStartOf[r.start] = seg.start
        stopStartOf[seg.start] = r.start
      }
    }
    return { segStartOf, stopStartOf }
  }, [timeline, table])

  // drop the selection if the stop vanished (window / shift change)
  useEffect(() => {
    if (selectedKey && table && !stops.some((s) => s.start === selectedKey)) setSelectedKey(null)
  }, [stops, selectedKey, table])

  // (re)fill the form whenever the selection changes
  useEffect(() => {
    if (!selectedKey) return
    const e = entries[selectedKey]
    if (e) {
      setChip(e.custom ? OTHER : e.reason)
      setCustom(e.custom ? e.reason : '')
      setLoss(e.loss)
      setCategory(e.category)
      setSub(e.sub)
      setNote(e.note)
      setOperator(e.operator)
    } else {
      setChip(null)
      setCustom('')
      setLoss('Availability Loss')
      setCategory('Unplanned Stop')
      setSub('Mechanical')
      setNote('')
      // keep operator name between entries — it's the same person
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey])

  // colour/label overrides for the timeline from entered reasons (segment-keyed)
  const overrides: Record<string, SegmentOverride> = useMemo(() => {
    const o: Record<string, SegmentOverride> = {}
    for (const [segStart, stopStart] of Object.entries(stopStartOf)) {
      const e = entries[stopStart]
      if (e) o[segStart] = { type: timelineTypeFor(e.loss), label: e.reason }
    }
    return o
  }, [entries, stopStartOf])

  const onStripSelect = (seg: TimelineSegment) => {
    const k = stopStartOf[seg.start]
    if (k) setSelectedKey(k)
  }

  const alarmSuggestion: Suggestion | null =
    selected && stopKind(selected) === 'downtime' && selected.site_reason
      ? suggestionFromAlarm(selected.site_reason)
      : null

  const applyChip = (s: Suggestion | null, key: string) => {
    setChip(key)
    if (s) {
      setLoss(s.loss)
      setCategory(s.category)
      setSub(s.sub)
    }
  }

  const reasonText = chip === OTHER ? custom.trim() : (chip ?? '')
  const canSave = !!selected && reasonText.length > 0

  const onSave = () => {
    if (!selected || !canSave) return
    const e: ReasonEntry = {
      stopStart: selected.start,
      stopEnd: selected.end,
      durationMin: selected.duration_min,
      reason: reasonText,
      loss,
      category,
      sub,
      note: note.trim(),
      operator: operator.trim(),
      custom: chip === OTHER,
      savedAt: new Date().toISOString(),
    }
    saveEntry(e)
    setSavedFlash(selected.start)
    window.setTimeout(() => setSavedFlash(null), 1800)
  }

  const onDelete = () => {
    if (!selected) return
    deleteEntry(selected.start)
    setChip(null)
    setCustom('')
    setNote('')
  }

  // entries for the stops in this window; end/duration come from the LIVE stop
  // when it is in view (an ongoing stop keeps growing after the reason is saved)
  const windowEntries = stops
    .map((s) => {
      const e = entries[s.start]
      return e ? { ...e, stopEnd: s.end, durationMin: s.duration_min, ongoing: s.ongoing } : null
    })
    .filter(Boolean) as (ReasonEntry & { ongoing: boolean })[]

  const exportCsv = () => {
    const header = 'stop_start,stop_end,duration_min,ongoing,loss,category,sub_category,reason,note,operator,saved_at\n'
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const body = windowEntries
      .map((e) =>
        [e.stopStart, e.stopEnd, e.durationMin, e.ongoing ? 'yes' : 'no', e.loss, e.category, e.sub, e.reason, e.note, e.operator, e.savedAt]
          .map(esc)
          .join(','),
      )
      .join('\n')
    const blob = new Blob([header + body], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `downtime_reasons_${windowLabel}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const chipEl = (key: string, label: string, s: Suggestion | null, tag?: string) => (
    <button
      key={key}
      type="button"
      className={`rchip ${chip === key ? 'on' : ''}`}
      onClick={() => applyChip(s, key)}
      title={s ? `${s.loss} · ${s.category} · ${s.sub}` : undefined}
    >
      {tag && <span className="rtag">{tag}</span>}
      {label}
    </button>
  )

  return (
    <div className="grid">
      <div className="banner">
        <b>Preview.</b> Reasons entered here are saved only in this browser (no server yet). Once the flow is
        approved they will be stored centrally and feed the dashboard's silver "no reason" stops.
      </div>

      <TimelineStrip
        timeline={timeline}
        focus={focus}
        overrides={overrides}
        selectedKey={selectedKey ? (segStartOf[selectedKey] ?? null) : null}
        onSelect={onStripSelect}
        title="Shift timeline — select a stop"
      />

      <div className="row-input">
        {/* -------- stop list -------- */}
        <div className="card">
          <h3>
            Stops in this window <InfoDot id="input" />
          </h3>
          <p className="sub">
            {stops.length} stop{stops.length === 1 ? '' : 's'} ·{' '}
            {windowEntries.length} with a reason entered
            {truncated ? ` · showing the latest ${MAX_STOPS} — narrow the date range to see all` : ''}
          </p>
          <div className="stoplist">
            {stops.map((s) => {
              const e = entries[s.start]
              const kind = stopKind(s)
              const isSel = s.start === selectedKey
              return (
                <button
                  key={s.start}
                  type="button"
                  className={`stoprow ${isSel ? 'sel' : ''} ${savedFlash === s.start ? 'flash' : ''}`}
                  onClick={() => setSelectedKey(s.start)}
                >
                  <span
                    className="dotkey"
                    style={{
                      background: e
                        ? timelineTypeFor(e.loss) === 'planned'
                          ? 'var(--planned)'
                          : 'var(--downtime)'
                        : kind === 'downtime'
                          ? 'var(--downtime)'
                          : kind === 'planned'
                            ? 'var(--planned)'
                            : 'var(--noreason)',
                    }}
                  />
                  <span className="stoptime">
                    {s.start.slice(5, 10)} {hm(s.start)}–{hm(s.end)}
                  </span>
                  <span className="stopdur">
                    {dur(s.duration_min)}
                    {s.ongoing ? ' ▶' : ''}
                  </span>
                  <span className="stoplabel">
                    {e ? (
                      <>
                        <span className="ok">✓</span> {e.reason}
                        <span className="note"> · {e.loss}</span>
                      </>
                    ) : (
                      <>
                        {kind === 'downtime' ? `Alarm: ${s.site_reason}` : kind === 'planned' ? s.site_reason : 'No reason recorded'}
                        {s.alarm_count ? <span className="note"> · {s.alarm_count} alarms</span> : null}
                      </>
                    )}
                  </span>
                  {!e && <span className="pill needs">needs reason</span>}
                </button>
              )
            })}
            {stops.length === 0 && (
              <div className="note" style={{ padding: 8 }}>
                {table ? 'No stops in the selected window / shift.' : 'Loading stops…'}
              </div>
            )}
          </div>
        </div>

        {/* -------- reason form -------- */}
        <div className="card">
          <h3>Downtime reason</h3>
          {!selected ? (
            <p className="sub">Select a stop on the timeline or in the list to enter its reason.</p>
          ) : (
            <>
              <div className="stophead">
                <div>
                  <b>
                    {selected.start.slice(0, 10)} · {hm(selected.start)} – {hm(selected.end)}
                  </b>{' '}
                  · {dur(selected.duration_min)}
                  {selected.ongoing ? ' · still ongoing' : ''}
                </div>
                <div className="note">
                  {stopKind(selected) === 'downtime'
                    ? `SCADA alarm during this stop: ${selected.site_reason}${selected.alarm_count ? ` (${selected.alarm_count} alarms)` : ''}`
                    : 'No SCADA alarm was recorded during this stop.'}
                </div>
              </div>

              <div className="fieldlabel">Suggested reasons</div>
              <div className="chips">
                {alarmSuggestion && chipEl(alarmSuggestion.reason, alarmSuggestion.reason, alarmSuggestion, 'alarm')}
                {recent.map((r) => chipEl(r, r, null, 'recent'))}
              </div>
              {CATALOG.map((g) => (
                <div key={g.group}>
                  <div className="chipgroup">{g.group}</div>
                  <div className="chips">{g.items.map((it) => chipEl(it.reason, it.reason, it))}</div>
                </div>
              ))}
              <div className="chips" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className={`rchip other ${chip === OTHER ? 'on' : ''}`}
                  onClick={() => setChip(OTHER)}
                >
                  ✎ Other…
                </button>
                {chip === OTHER && (
                  <input
                    type="text"
                    className="otherinput"
                    placeholder="Type the reason"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                    autoFocus
                  />
                )}
              </div>

              <div className="fieldlabel" style={{ marginTop: 12 }}>
                Classification <span className="note">(pre-filled from the reason — adjust if needed)</span>
              </div>
              <div className="selrow">
                <select
                  value={loss}
                  onChange={(e) => {
                    const l = e.target.value as LossType
                    setLoss(l)
                    if (!CATEGORY_OPTIONS[l].includes(category)) setCategory(CATEGORY_OPTIONS[l][0])
                  }}
                  aria-label="Loss type"
                >
                  {LOSS_TYPES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
                <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Loss category">
                  {[...new Set([...CATEGORY_OPTIONS[loss], category])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select value={sub} onChange={(e) => setSub(e.target.value)} aria-label="Loss sub-category">
                  {[...new Set([...SUB_OPTIONS, sub])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="fieldlabel" style={{ marginTop: 12 }}>
                Note <span className="note">(optional)</span>
              </div>
              <textarea
                className="notebox"
                rows={2}
                placeholder="Anything else worth recording — e.g. what was done to restart"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="selrow" style={{ marginTop: 8 }}>
                <input
                  type="text"
                  className="otherinput"
                  placeholder="Operator name (optional)"
                  value={operator}
                  onChange={(e) => setOperator(e.target.value)}
                  style={{ maxWidth: 260 }}
                />
              </div>

              <div className="toolbar" style={{ marginTop: 14, marginBottom: 0 }}>
                <button type="button" className="btn primary" onClick={onSave} disabled={!canSave}>
                  {entries[selected.start] ? 'Update reason' : 'Save reason'}
                </button>
                {entries[selected.start] && (
                  <button type="button" className="btn" onClick={onDelete}>
                    Remove
                  </button>
                )}
                <button type="button" className="btn" onClick={() => setSelectedKey(null)}>
                  Cancel
                </button>
                {savedFlash === selected.start && <span className="ok">✓ Saved (local preview)</span>}
              </div>
            </>
          )}
        </div>
      </div>

      {/* -------- entered reasons summary -------- */}
      <div className="card">
        <div className="toolbar">
          <h3 style={{ marginRight: 'auto' }}>Entered reasons — this window</h3>
          <button type="button" className="btn" onClick={exportCsv} disabled={windowEntries.length === 0}>
            ⬇ Export CSV
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (window.confirm('Remove ALL reasons saved in this browser (every date, not just this window)?')) clearAll()
            }}
            disabled={Object.keys(entries).length === 0}
          >
            Clear all (this browser)
          </button>
        </div>
        <table className="data">
          <thead>
            <tr>
              <th>Start</th>
              <th>End</th>
              <th style={{ textAlign: 'right' }}>Duration</th>
              <th>Loss</th>
              <th>Category</th>
              <th>Sub-category</th>
              <th>Reason</th>
              <th>Note</th>
              <th>Operator</th>
            </tr>
          </thead>
          <tbody>
            {windowEntries.map((e) => (
              <tr key={e.stopStart} onClick={() => setSelectedKey(e.stopStart)} style={{ cursor: 'pointer' }}>
                <td className="num">{e.stopStart.slice(5, 16)}</td>
                <td className="num">
                  {e.stopEnd.slice(5, 16)}
                  {e.ongoing ? ' ▶' : ''}
                </td>
                <td className="num">{dur(e.durationMin)}</td>
                <td>
                  <span
                    className="pill"
                    style={{ color: timelineTypeFor(e.loss) === 'planned' ? 'var(--planned)' : 'var(--downtime)' }}
                  >
                    {e.loss}
                  </span>
                </td>
                <td>{e.category}</td>
                <td>{e.sub}</td>
                <td style={{ color: 'var(--ink)' }}>{e.reason}</td>
                <td className="note">{e.note}</td>
                <td>{e.operator}</td>
              </tr>
            ))}
            {windowEntries.length === 0 && (
              <tr>
                <td colSpan={9} className="note">
                  Nothing entered yet for this window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
