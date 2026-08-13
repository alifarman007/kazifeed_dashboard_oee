import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { Sku, SpeedRow } from '../api'
import { bucketLabel, num } from '../format'
import { axisTick, tooltipStyle, usePalette } from '../theme'
import InfoDot from './InfoDot'

// Zone 2 of the mockup: SKU-wise production rows + side-by-side comparison +
// production speed over time (stacked by SKU).

export default function SkuPanel({
  skus,
  speed,
}: {
  skus: { skus: Sku[]; dosing_coverage: number } | null
  speed: { unit: string; recipes: string[]; series: SpeedRow[] } | null
}) {
  const p = usePalette()
  const top = (skus?.skus ?? []).slice(0, 8)

  const compare = top.slice(0, 6).map((s) => ({
    name: s.recipe.replace(/\s*\(\d+\)\s*$/, ''), // trim the (code) for axis space
    Accuracy: s.accuracy,
    Performance: s.performance,
  }))

  // Recipe names contain dots ("HY-004.5"), which Recharts string dataKeys
  // parse as nested paths, and function dataKeys break v3 stacking — so map
  // each recipe onto a safe synthetic key (s0, s1, …) and keep the real name
  // in `name` for the legend/tooltip.
  const speedNames = [...(speed?.recipes ?? [])]
  if ((speed?.series ?? []).some((r) => (r as Record<string, unknown>)['Other'] !== undefined))
    speedNames.push('Other')
  const speedKeys = speedNames.map((name, i) => ({ safe: `s${i}`, name }))
  const speedData = (speed?.series ?? []).map((r) => {
    const row: Record<string, string | number> = {
      label: bucketLabel(r.bucket, speed?.unit ?? 'hour'),
    }
    for (const k of speedKeys) {
      const v = (r as Record<string, unknown>)[k.name]
      if (typeof v === 'number') row[k.safe] = v
    }
    return row
  })

  return (
    <div className="row2">
      <div className="card">
        <h3>SKU-wise production <InfoDot id="sku" /></h3>
        <p className="sub">
          Good = within dosing tolerance{' '}
          {skus && skus.dosing_coverage < 1 ? `· dosing data covers ${(skus.dosing_coverage * 100).toFixed(0)}% of batches` : ''}
        </p>
        <table className="data">
          <thead>
            <tr>
              <th>SKU</th>
              <th style={{ textAlign: 'right' }}>Batches</th>
              <th style={{ textAlign: 'right' }}>Tonnes</th>
              <th style={{ textAlign: 'right' }}>Good</th>
              <th style={{ textAlign: 'right' }}>Out-of-tol</th>
              <th style={{ textAlign: 'right' }}>Cycle</th>
            </tr>
          </thead>
          <tbody>
            {top.map((s) => (
              <tr key={s.recipe}>
                <td style={{ color: 'var(--ink)' }}>{s.recipe}</td>
                <td className="num">{num(s.batches)}</td>
                <td className="num">{num(s.tonnes, 1)}</td>
                <td className="num" style={{ color: 'var(--good-text)' }}>
                  {num(s.good_batches)}
                </td>
                <td className="num" style={{ color: s.bad_batches ? 'var(--downtime)' : undefined }}>
                  {num(s.bad_batches)}
                </td>
                <td className="num">{s.median_cycle_min == null ? '—' : `${s.median_cycle_min}m`}</td>
              </tr>
            ))}
            {top.length === 0 && (
              <tr>
                <td colSpan={6} className="note">
                  No production in the selected window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="grid">
        <div className="card">
          <h3>SKU comparison — accuracy &amp; performance <InfoDot id="skucompare" /></h3>
          <ResponsiveContainer width="100%" height={170}>
            <BarChart data={compare} margin={{ top: 4, right: 8, bottom: 0, left: -18 }} barGap={2}>
              <CartesianGrid stroke={p.grid} vertical={false} />
              <XAxis dataKey="name" tick={{ ...axisTick(p), fontSize: 10 }} tickLine={false} axisLine={{ stroke: p.grid }} interval={0} />
              <YAxis domain={[0, 100]} tick={axisTick(p)} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={tooltipStyle(p)} cursor={{ fill: p.grid, opacity: 0.4 }} formatter={(v) => `${Number(v ?? 0).toFixed(1)}%`} />
              <Legend wrapperStyle={{ fontSize: 12, color: p.ink2 }} />
              <Bar dataKey="Accuracy" fill={p.quality} maxBarSize={18} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="Performance" fill={p.performance} maxBarSize={18} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <h3>Production speed — tonnes per {speed?.unit === 'day' ? 'day' : 'hour'} <InfoDot id="speed" /></h3>
          <ResponsiveContainer width="100%" height={170}>
            {/* step lines per SKU — the mockup's speed-over-time form */}
            <LineChart data={speedData} margin={{ top: 4, right: 8, bottom: 0, left: -14 }}>
              <CartesianGrid stroke={p.grid} vertical={false} />
              <XAxis dataKey="label" tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} interval="preserveStartEnd" />
              <YAxis tick={axisTick(p)} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={tooltipStyle(p)} cursor={{ stroke: p.grid }} formatter={(v) => `${Number(v ?? 0).toFixed(2)} t`} />
              <Legend wrapperStyle={{ fontSize: 11, color: p.ink2 }} />
              {speedKeys.map((k, i) => (
                <Line
                  key={k.safe}
                  dataKey={k.safe}
                  name={k.name}
                  type="stepAfter"
                  stroke={k.name === 'Other' ? p.noreason : p.categorical[i % p.categorical.length]}
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
