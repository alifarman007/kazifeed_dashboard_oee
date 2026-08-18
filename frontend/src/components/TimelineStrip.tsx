import { useMemo, useState } from 'react'
import type { Timeline, TimelineSegment } from '../api'
import { dur, hm } from '../format'
import { usePalette } from '../theme'
import InfoDot from './InfoDot'

// Custom SVG strip: green running / red downtime / yellow planned break /
// silver stop-without-reason — the mockup's shift timeline.
//
// Optional props (used by the Input tab):
//   focus      — intervals to keep at full opacity (e.g. the selected shift);
//                everything outside is dimmed
//   overrides  — per-stop {type,label} replacing the DB-derived colour/label,
//                keyed by segment start (operator-entered reasons)
//   selectedKey / onSelect — make stop segments clickable and outline one

export interface Interval {
  start: string
  end: string
}
export interface SegmentOverride {
  type: TimelineSegment['type']
  label: string
}

export function toMs(dt: string): number {
  return new Date(dt.replace(' ', 'T')).getTime() // naive local, consistent
}

export default function TimelineStrip({
  timeline,
  focus,
  overrides,
  selectedKey,
  onSelect,
  title = 'Shift timeline',
}: {
  timeline: Timeline | null
  focus?: Interval[]
  overrides?: Record<string, SegmentOverride>
  selectedKey?: string | null
  onSelect?: (seg: TimelineSegment) => void
  title?: string
}) {
  const p = usePalette()
  const [hover, setHover] = useState<{ seg: TimelineSegment; x: number } | null>(null)

  // Everything time-related is parsed ONCE here (segments × focus intervals
  // × Date parsing per render was measurably slow on year-long windows).
  const { segs, ticks, geom, focusPx } = useMemo(() => {
    const empty = {
      segs: [] as TimelineSegment[], t0: 0, t1: 1,
      ticks: [] as { frac: number; label: string }[],
      geom: [] as { x: number; w: number; inFocus: boolean }[],
      focusPx: [] as { x0: number; x1: number }[],
    }
    if (!timeline || timeline.segments.length === 0) return empty
    const t0 = toMs(timeline.start)
    const t1 = Math.max(toMs(timeline.end), t0 + 1)
    const span = t1 - t0
    const stepMs = span > 3 * 86400e3 ? 86400e3 : span > 8 * 3600e3 ? 4 * 3600e3 : 3600e3
    const ticks: { frac: number; label: string }[] = []
    for (let t = Math.ceil(t0 / stepMs) * stepMs; t <= t1; t += stepMs) {
      const d = new Date(t)
      const label =
        stepMs >= 86400e3
          ? `${d.getMonth() + 1}/${d.getDate()}`
          : `${String(d.getHours()).padStart(2, '0')}:00`
      ticks.push({ frac: (t - t0) / span, label })
    }
    const fMs = (focus ?? []).map((f) => ({ s: toMs(f.start), e: toMs(f.end) }))
    const geom = timeline.segments.map((s) => {
      const sMs = toMs(s.start)
      const eMs = toMs(s.end)
      return {
        x: ((sMs - t0) / span) * 100,
        w: Math.max(0.08, ((eMs - sMs) / span) * 100),
        inFocus: fMs.length === 0 || fMs.some((f) => eMs > f.s && sMs < f.e),
      }
    })
    const focusPx = fMs
      .map((f) => ({ x0: Math.max(0, ((f.s - t0) / span) * 100), x1: Math.min(100, ((f.e - t0) / span) * 100) }))
      .filter((f) => f.x1 > 0 && f.x0 < 100)
    return { segs: timeline.segments, t0, t1, ticks, geom, focusPx }
  }, [timeline, focus])

  if (!timeline) return null
  const color = (t: TimelineSegment['type']) =>
    t === 'running' ? p.running : t === 'downtime' ? p.downtime : t === 'planned' ? p.planned : p.noreason
  const effective = (s: TimelineSegment): { type: TimelineSegment['type']; label: string; overridden: boolean } => {
    const o = overrides?.[s.start]
    return o ? { type: o.type, label: o.label, overridden: true } : { type: s.type, label: s.label, overridden: false }
  }
  const selectable = !!onSelect

  return (
    <div className="card">
      <h3>
        {title} <InfoDot id="timeline" />
      </h3>
      <p className="sub">
        {timeline.start} → {timeline.end}
        {selectable ? ' · click a red or grey stop to enter its reason' : ''}
      </p>
      <div style={{ position: 'relative' }}>
        <svg width="100%" height="46" preserveAspectRatio="none" style={{ display: 'block' }}>
          {segs.map((s, i) => {
            const { x, w, inFocus } = geom[i]
            const eff = effective(s)
            const isStop = s.type !== 'running'
            const selected = selectedKey != null && s.start === selectedKey
            return (
              <rect
                key={i}
                x={`${x}%`}
                y={4}
                width={`${w}%`}
                height={26}
                rx={2}
                fill={color(eff.type)}
                opacity={inFocus ? 1 : 0.22}
                stroke={selected ? p.ink : 'none'}
                strokeWidth={selected ? 2.5 : 0}
                style={{ cursor: selectable && isStop ? 'pointer' : 'default' }}
                onMouseEnter={(e) => setHover({ seg: s, x: e.clientX })}
                onMouseLeave={() => setHover(null)}
                onClick={() => selectable && isStop && onSelect(s)}
              />
            )
          })}
          {/* focus (shift) boundaries */}
          {focusPx.map((f, i) => (
            <g key={`f${i}`}>
              <line x1={`${f.x0}%`} x2={`${f.x0}%`} y1={2} y2={32} stroke={p.ink2} strokeWidth={1} strokeDasharray="2 2" />
              <line x1={`${f.x1}%`} x2={`${f.x1}%`} y1={2} y2={32} stroke={p.ink2} strokeWidth={1} strokeDasharray="2 2" />
            </g>
          ))}
          {ticks.map((tk, i) => (
            <g key={i}>
              <line x1={`${tk.frac * 100}%`} x2={`${tk.frac * 100}%`} y1={30} y2={36} stroke={p.muted} strokeWidth={1} />
              <text x={`${tk.frac * 100}%`} y={45} fontSize={10} fill={p.muted} textAnchor="middle">
                {tk.label}
              </text>
            </g>
          ))}
        </svg>
        {hover && (() => {
          const eff = effective(hover.seg)
          return (
            <div
              style={{
                position: 'absolute',
                top: -6,
                left: Math.min(Math.max(hover.x - 180, 8), window.innerWidth - 340),
                transform: 'translateY(-100%)',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 12.5,
                color: 'var(--ink-2)',
                pointerEvents: 'none',
                whiteSpace: 'nowrap',
                zIndex: 10,
                boxShadow: '0 6px 18px rgba(0,0,0,0.15)',
              }}
            >
              <b style={{ color: 'var(--ink)' }}>{eff.label}</b>
              {eff.overridden ? <span className="note"> · reason entered</span> : null}
              <br />
              {hm(hover.seg.start)} – {hm(hover.seg.end)} ·{' '}
              {dur((toMs(hover.seg.end) - toMs(hover.seg.start)) / 60000)}
              {hover.seg.alarm_count ? ` · ${hover.seg.alarm_count} alarms` : ''}
            </div>
          )
        })()}
      </div>
      <div className="timeline-legend">
        <span className="key">
          <span className="dotkey" style={{ background: p.running }} /> Production running
        </span>
        <span className="key">
          <span className="dotkey" style={{ background: p.downtime }} /> Downtime{overrides ? ' (alarm or entered reason)' : ' (alarm recorded)'}
        </span>
        <span className="key">
          <span className="dotkey" style={{ background: p.planned }} /> Planned break
        </span>
        <span className="key">
          <span className="dotkey" style={{ background: p.noreason }} /> Stopped, no reason recorded
        </span>
        {focus && focus.length > 0 && (
          <span className="key note">┆ dashed lines = selected shift · dimmed = outside shift</span>
        )}
      </div>
    </div>
  )
}
