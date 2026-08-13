import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { HourlyBucket, Summary } from '../api'
import { bucketLabel, num, pct } from '../format'
import { axisTick, tooltipStyle, usePalette } from '../theme'
import InfoDot from './InfoDot'

type Metric = 'availability' | 'performance' | 'quality'

function Gauge({ value, color }: { value: number | null; color: string }) {
  const p = usePalette()
  const R = 54
  const C = 2 * Math.PI * R
  const frac = value == null ? 0 : Math.max(0, Math.min(1, value / 100))
  return (
    <svg width="150" height="150" viewBox="0 0 150 150" role="img" aria-label={`OEE ${pct(value)}`}>
      <circle cx="75" cy="75" r={R} fill="none" stroke={p.grid} strokeWidth="12" />
      <circle
        cx="75"
        cy="75"
        r={R}
        fill="none"
        stroke={color}
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={`${C * frac} ${C}`}
        transform="rotate(-90 75 75)"
      />
      <text x="75" y="72" textAnchor="middle" fontSize="30" fontWeight="600" fill={p.ink}>
        {value == null ? '—' : `${Math.round(value)}%`}
      </text>
      <text x="75" y="94" textAnchor="middle" fontSize="12" fill={p.muted}>
        OEE
      </text>
    </svg>
  )
}

export default function OeePanel({
  summary,
  hourly,
}: {
  summary: Summary | null
  hourly: { unit: string; buckets: HourlyBucket[] } | null
}) {
  const p = usePalette()
  const [metric, setMetric] = useState<Metric>('availability')
  const colors: Record<Metric, string> = {
    availability: p.availability,
    performance: p.performance,
    quality: p.quality,
  }
  const rows: { key: Metric; label: string; value: number | null }[] = summary
    ? [
        { key: 'availability', label: 'Availability', value: summary.availability },
        { key: 'performance', label: 'Performance', value: summary.performance },
        { key: 'quality', label: 'Quality (dosing accuracy)', value: summary.quality },
      ]
    : []

  const data = (hourly?.buckets ?? []).map((b) => ({
    ...b,
    label: bucketLabel(b.bucket, b.unit),
    value: b[metric],
  }))

  return (
    <div className="row-oee">
      <div className="card">
        <h3>OEE — selected period <InfoDot id="oee" /></h3>
        <p className="sub">Availability × Performance × Quality</p>
        <div className="gauge-wrap">
          <Gauge value={summary?.oee ?? null} color={p.accent} />
          <div className="apq">
            {rows.map((r) => (
              <div
                key={r.key}
                className={`apq-row ${metric === r.key ? 'selected' : ''}`}
                onClick={() => setMetric(r.key)}
                role="button"
                title={`Show hourly ${r.label.toLowerCase()}`}
              >
                <div className="apq-head">
                  <span>{r.label}</span>
                  <b>{pct(r.value)}</b>
                </div>
                <div className="apq-track">
                  <div
                    className="apq-fill"
                    style={{
                      width: `${Math.max(0, Math.min(100, r.value ?? 0))}%`,
                      background: colors[r.key],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
        {summary && (
          <div className="tiles" style={{ marginTop: 12 }}>
            <div className="tile">
              <div className="label">Batches</div>
              <div className="value">{num(summary.batches)}</div>
              <div className="hint">
                {num(summary.good_batches)} in tol · {num(summary.bad_batches)} out
              </div>
            </div>
            <div className="tile">
              <div className="label">Production</div>
              <div className="value">{num(summary.tonnes)} t</div>
              <div className="hint">target {num(summary.set_tonnes)} t</div>
            </div>
            <div className="tile">
              <div className="label">Downtime</div>
              <div className="value">{num(summary.time.downtime_min)} m</div>
              <div className="hint">{num(summary.time.noreason_min)} m without reason</div>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h3>
          {metric === 'availability' ? 'Availability' : metric === 'performance' ? 'Performance' : 'Quality'} by{' '}
          {hourly?.unit === 'day' ? 'day' : 'hour'} <InfoDot id="hourly" />
        </h3>
        <p className="sub">Click an OEE bar on the left to switch metric</p>
        <ResponsiveContainer width="100%" height={230}>
          <BarChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
            <CartesianGrid stroke={p.grid} vertical={false} />
            <XAxis dataKey="label" tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} interval="preserveStartEnd" />
            <YAxis domain={[0, 100]} tick={axisTick(p)} tickLine={false} axisLine={false} />
            <Tooltip
              contentStyle={tooltipStyle(p)}
              cursor={{ fill: p.grid, opacity: 0.4 }}
              formatter={(v) => [`${Number(v ?? 0).toFixed(1)}%`]}
              labelFormatter={(l) => String(l)}
            />
            <Bar dataKey="value" fill={colors[metric]} maxBarSize={24} radius={[4, 4, 0, 0]} name="%" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
