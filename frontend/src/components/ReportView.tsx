import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { Report } from '../api'
import { dayLabel, dur, num, pct } from '../format'
import { axisTick, tooltipStyle, usePalette } from '../theme'
import InfoDot from './InfoDot'
import WaterfallPanel from './WaterfallPanel'

// "Comprehensive reporting" page: trends, shift comparison, pareto, waterfall.

export default function ReportView({ report }: { report: Report | null }) {
  const p = usePalette()
  if (!report) return <div className="note">Loading report…</div>

  const daily = report.daily.map((d) => ({ ...d, label: dayLabel(d.date + ' ') }))
  const s = report.summary

  // Pareto: each loss's share of total stop minutes + cumulative, one 0-100% axis
  const totalLoss = report.pareto.items.reduce((t, it) => t + (it.minutes ?? 0), 0) || 1
  let cum = 0
  const paretoData = report.pareto.items.slice(0, 10).map((it) => {
    const share = ((it.minutes ?? 0) / totalLoss) * 100
    cum += share
    return {
      key: it.key,
      short: it.key.length > 16 ? it.key.slice(0, 15) + '…' : it.key,
      share: Math.round(share * 10) / 10,
      cumulative: Math.round(cum * 10) / 10,
      minutes: it.minutes ?? 0,
    }
  })

  // by-shift trend small multiples (per day, one line per shift)
  const shiftNames = [...new Set(report.daily_shifts.map((r) => r.shift))]
  const trendByMetric = (metric: 'oee' | 'availability' | 'performance' | 'quality') => {
    const byDate = new Map<string, Record<string, string | number | null>>()
    for (const r of report.daily_shifts) {
      const row = byDate.get(r.date) ?? { label: dayLabel(r.date + ' ') }
      row[r.shift] = r[metric]
      byDate.set(r.date, row)
    }
    return [...byDate.values()]
  }

  return (
    <div className="grid">
      <div className="card">
        <h3>Period summary <InfoDot id="report" /></h3>
        <div className="tiles">
          <div className="tile">
            <div className="label">OEE</div>
            <div className="value">{pct(s.oee)}</div>
            <div className="hint">
              A {pct(s.availability)} · P {pct(s.performance)} · Q {pct(s.quality)}
            </div>
          </div>
          <div className="tile">
            <div className="label">Production</div>
            <div className="value">{num(s.tonnes)} t</div>
            <div className="hint">{num(s.batches)} batches</div>
          </div>
          <div className="tile">
            <div className="label">Downtime</div>
            <div className="value">{dur(s.time.downtime_min)}</div>
            <div className="hint">of {dur(s.time.planned_min)} planned</div>
          </div>
          <div className="tile">
            <div className="label">Batches in tolerance</div>
            <div className="value">{num(s.good_batches)}</div>
            <div className="hint">{num(s.bad_batches)} out of tolerance</div>
          </div>
        </div>
      </div>

      <div className="row2">
        <div className="card">
          <h3>OEE trend by day</h3>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={daily} margin={{ top: 6, right: 10, bottom: 0, left: -18 }}>
              <CartesianGrid stroke={p.grid} vertical={false} />
              <XAxis dataKey="label" tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} />
              <YAxis domain={[0, 100]} tick={axisTick(p)} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={tooltipStyle(p)} formatter={(v) => `${Number(v ?? 0).toFixed(1)}%`} />
              <Legend wrapperStyle={{ fontSize: 12, color: p.ink2 }} />
              <Line type="monotone" dataKey="oee" name="OEE" stroke={p.accent} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
              <Line type="monotone" dataKey="availability" name="Availability" stroke={p.availability} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="performance" name="Performance" stroke={p.performance} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="quality" name="Quality" stroke={p.quality} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <h3>Daily production &amp; downtime</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={daily} margin={{ top: 6, right: 10, bottom: 0, left: -14 }} barGap={2}>
              <CartesianGrid stroke={p.grid} vertical={false} />
              <XAxis dataKey="label" tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} />
              <YAxis tick={axisTick(p)} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={tooltipStyle(p)}
                formatter={(v, name) =>
                  name === 'Tonnes' ? [`${num(Number(v ?? 0))} t`, String(name)] : [dur(Number(v ?? 0)), String(name)]
                }
              />
              <Legend wrapperStyle={{ fontSize: 12, color: p.ink2 }} />
              <Bar dataKey="tonnes" name="Tonnes" fill={p.accent} maxBarSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="downtime_min" name="Downtime (min)" fill={p.downtime} maxBarSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="row2">
        <div className="card">
          <h3>Shift comparison</h3>
          <p className="sub">Same period, split by configured shift hours</p>
          <table className="data">
            <thead>
              <tr>
                <th>Shift</th>
                <th style={{ textAlign: 'right' }}>OEE</th>
                <th style={{ textAlign: 'right' }}>Avail.</th>
                <th style={{ textAlign: 'right' }}>Perf.</th>
                <th style={{ textAlign: 'right' }}>Quality</th>
                <th style={{ textAlign: 'right' }}>Batches</th>
                <th style={{ textAlign: 'right' }}>Tonnes</th>
                <th style={{ textAlign: 'right' }}>Downtime</th>
              </tr>
            </thead>
            <tbody>
              {report.shifts.map((sh) => (
                <tr key={sh.shift}>
                  <td style={{ color: 'var(--ink)' }}>{sh.shift}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{pct(sh.oee)}</td>
                  <td className="num">{pct(sh.availability)}</td>
                  <td className="num">{pct(sh.performance)}</td>
                  <td className="num">{pct(sh.quality)}</td>
                  <td className="num">{num(sh.batches)}</td>
                  <td className="num">{num(sh.tonnes)}</td>
                  <td className="num">{dur(sh.downtime_min)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Top losses — Pareto <InfoDot id="pareto" /></h3>
          <p className="sub">Bars: share of total stop time · line: cumulative share</p>
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={paretoData} margin={{ top: 6, right: 10, bottom: 30, left: -14 }}>
              <CartesianGrid stroke={p.grid} vertical={false} />
              <XAxis
                dataKey="short"
                tick={{ ...axisTick(p), fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: p.grid }}
                interval={0}
                angle={-30}
                textAnchor="end"
              />
              <YAxis domain={[0, 100]} tick={axisTick(p)} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={tooltipStyle(p)}
                formatter={(v, name, item) => {
                  const it = (item as { payload?: { minutes?: number } })?.payload
                  return name === 'Share'
                    ? [`${Number(v ?? 0).toFixed(1)}% (${dur(it?.minutes ?? 0)})`, 'Share']
                    : [`${Number(v ?? 0).toFixed(1)}%`, 'Cumulative']
                }}
                labelFormatter={(_, pl) =>
                  (pl as unknown as { payload?: { key?: string } }[] | undefined)?.[0]?.payload?.key ?? ''
                }
              />
              <Bar dataKey="share" name="Share" fill={p.downtime} maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Line dataKey="cumulative" name="Cumulative" stroke={p.accent} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {report.daily_shifts.length > 0 && (
        <div className="card">
          <h3>Trends by shift <InfoDot id="shifttrend" /></h3>
          <p className="sub">One line per shift, per day — the mockup's side-by-side shift trend charts</p>
          <div className="row4">
            {(['oee', 'availability', 'performance', 'quality'] as const).map((metric) => (
              <div key={metric}>
                <p className="sub" style={{ margin: '0 0 4px', textTransform: 'capitalize' }}>
                  {metric} by shift
                </p>
                <ResponsiveContainer width="100%" height={140}>
                  <LineChart data={trendByMetric(metric)} margin={{ top: 4, right: 6, bottom: 0, left: -22 }}>
                    <CartesianGrid stroke={p.grid} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ ...axisTick(p), fontSize: 9.5 }}
                      tickLine={false}
                      axisLine={{ stroke: p.grid }}
                      interval="preserveStartEnd"
                    />
                    <YAxis domain={[0, 100]} tick={{ ...axisTick(p), fontSize: 9.5 }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle(p)} formatter={(v) => `${Number(v ?? 0).toFixed(1)}%`} />
                    {shiftNames.map((sh, i) => (
                      <Line
                        key={sh}
                        dataKey={sh}
                        stroke={p.categorical[i % p.categorical.length]}
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ))}
          </div>
          <div className="timeline-legend">
            {shiftNames.map((sh, i) => (
              <span className="key" key={sh}>
                <span className="dotkey" style={{ background: p.categorical[i % p.categorical.length] }} /> {sh}
              </span>
            ))}
          </div>
        </div>
      )}

      <WaterfallPanel steps={report.waterfall.steps} note={report.waterfall.note} />

      <div className="card">
        <h3>SKU summary</h3>
        <table className="data">
          <thead>
            <tr>
              <th>SKU</th>
              <th style={{ textAlign: 'right' }}>Batches</th>
              <th style={{ textAlign: 'right' }}>Tonnes</th>
              <th style={{ textAlign: 'right' }}>Good</th>
              <th style={{ textAlign: 'right' }}>Out-of-tol</th>
              <th style={{ textAlign: 'right' }}>Accuracy</th>
              <th style={{ textAlign: 'right' }}>Median cycle</th>
            </tr>
          </thead>
          <tbody>
            {report.skus.map((sk) => (
              <tr key={sk.recipe}>
                <td style={{ color: 'var(--ink)' }}>{sk.recipe}</td>
                <td className="num">{num(sk.batches)}</td>
                <td className="num">{num(sk.tonnes, 1)}</td>
                <td className="num" style={{ color: 'var(--good-text)' }}>{num(sk.good_batches)}</td>
                <td className="num">{num(sk.bad_batches)}</td>
                <td className="num">{pct(sk.accuracy)}</td>
                <td className="num">{sk.median_cycle_min == null ? '—' : `${sk.median_cycle_min}m`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
