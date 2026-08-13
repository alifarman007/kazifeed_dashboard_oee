import { useMemo, useState } from 'react'
import type { Timeline, TimelineSegment } from '../api'
import { dur, hm } from '../format'
import { usePalette } from '../theme'
import InfoDot from './InfoDot'

// Custom SVG strip: green running / red downtime / yellow planned break /
// silver stop-without-reason — the mockup's shift timeline.

function toMs(dt: string): number {
  return new Date(dt.replace(' ', 'T')).getTime() // naive local, consistent
}

export default function TimelineStrip({ timeline }: { timeline: Timeline | null }) {
  const p = usePalette()
  const [hover, setHover] = useState<{ seg: TimelineSegment; x: number } | null>(null)

  const { segs, t0, t1, ticks } = useMemo(() => {
    if (!timeline || timeline.segments.length === 0)
      return { segs: [], t0: 0, t1: 1, ticks: [] as { frac: number; label: string }[] }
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
    return { segs: timeline.segments, t0, t1, ticks }
  }, [timeline])

  if (!timeline) return null
  const span = t1 - t0
  const color = (t: TimelineSegment['type']) =>
    t === 'running' ? p.running : t === 'downtime' ? p.downtime : t === 'planned' ? p.planned : p.noreason

  return (
    <div className="card">
      <h3>Shift timeline <InfoDot id="timeline" /></h3>
      <p className="sub">
        {timeline.start} → {timeline.end}
      </p>
      <div style={{ position: 'relative' }}>
        <svg width="100%" height="46" preserveAspectRatio="none" style={{ display: 'block' }}>
          {segs.map((s, i) => {
            const x = ((toMs(s.start) - t0) / span) * 100
            const w = Math.max(0.08, ((toMs(s.end) - toMs(s.start)) / span) * 100)
            return (
              <rect
                key={i}
                x={`${x}%`}
                y={4}
                width={`${w}%`}
                height={26}
                rx={2}
                fill={color(s.type)}
                onMouseEnter={(e) => setHover({ seg: s, x: e.clientX })}
                onMouseLeave={() => setHover(null)}
              />
            )
          })}
          {ticks.map((tk, i) => (
            <g key={i}>
              <line x1={`${tk.frac * 100}%`} x2={`${tk.frac * 100}%`} y1={30} y2={36} stroke={p.muted} strokeWidth={1} />
              <text x={`${tk.frac * 100}%`} y={45} fontSize={10} fill={p.muted} textAnchor="middle">
                {tk.label}
              </text>
            </g>
          ))}
        </svg>
        {hover && (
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
            <b style={{ color: 'var(--ink)' }}>{hover.seg.label}</b>
            <br />
            {hm(hover.seg.start)} – {hm(hover.seg.end)} ·{' '}
            {dur((toMs(hover.seg.end) - toMs(hover.seg.start)) / 60000)}
            {hover.seg.alarm_count ? ` · ${hover.seg.alarm_count} alarms` : ''}
          </div>
        )}
      </div>
      <div className="timeline-legend">
        <span className="key">
          <span className="dotkey" style={{ background: p.running }} /> Production running
        </span>
        <span className="key">
          <span className="dotkey" style={{ background: p.downtime }} /> Downtime (alarm recorded)
        </span>
        <span className="key">
          <span className="dotkey" style={{ background: p.planned }} /> Planned break
        </span>
        <span className="key">
          <span className="dotkey" style={{ background: p.noreason }} /> Stopped, no reason recorded
        </span>
      </div>
    </div>
  )
}
