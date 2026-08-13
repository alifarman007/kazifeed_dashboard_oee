import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ParetoItem } from '../api'
import { useFetch } from '../hooks'
import { bucketLabel, dur } from '../format'
import { axisTick, tooltipStyle, usePalette } from '../theme'
import InfoDot from './InfoDot'
import { qs, type WindowParams } from '../api'

type Mode = 'loss' | 'category' | 'equipment' | 'alarms'

export default function LossPanel({
  win,
  pareto,
  mode,
  onMode,
}: {
  win: WindowParams
  pareto: { items: ParetoItem[] } | null
  mode: Mode
  onMode: (m: Mode) => void
}) {
  const p = usePalette()
  const [selected, setSelected] = useState<string | null>(null)

  const items = (pareto?.items ?? []).slice(0, 12)
  const isAlarmMode = mode === 'alarms'

  const breakdownUrl =
    selected && !isAlarmMode
      ? `/api/losses/hourly?${qs(win, { mode, key: selected })}`
      : null
  const { data: breakdown } = useFetch<{
    unit: string
    buckets: { bucket: string; minutes: number }[]
  }>(breakdownUrl)

  const barColor = (it: ParetoItem) =>
    it.kind === 'planned' ? p.planned : it.kind === 'noreason' ? p.noreason : p.downtime

  const bdata = (breakdown?.buckets ?? []).map((b) => ({
    ...b,
    label: bucketLabel(b.bucket, breakdown?.unit ?? 'hour'),
  }))

  return (
    <div className="row-loss">
      <div className="card">
        <div className="toolbar">
          <h3 style={{ marginRight: 'auto' }}>
            Losses — {isAlarmMode ? 'alarm frequency' : 'stop time'} <InfoDot id="losses" />
          </h3>
          <div className="seg" role="tablist">
            {(
              [
                ['loss', 'All losses'],
                ['category', 'Category'],
                ['equipment', 'Equipment'],
                ['alarms', 'Alarm counts'],
              ] as [Mode, string][]
            ).map(([m, label]) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => { onMode(m); setSelected(null) }}>
                {label}
              </button>
            ))}
          </div>
          <button className="btn" onClick={() => { onMode('loss'); setSelected(null) }} title="Reset filters and selection">
            ↺ Reset
          </button>
        </div>
        <p className="sub">
          {isAlarmMode
            ? 'How often each alarm fired (durations are not recorded by the SCADA)'
            : 'Estimated stop minutes attributed to the alarms seen during each stop — click a bar for its time profile'}
        </p>
        <ResponsiveContainer width="100%" height={Math.max(180, items.length * 30 + 40)}>
          <BarChart data={items} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 10 }}>
            <CartesianGrid stroke={p.grid} horizontal={false} />
            <XAxis type="number" tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} />
            <YAxis
              type="category"
              dataKey="key"
              width={210}
              tick={{ ...axisTick(p), fontSize: 11.5 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              contentStyle={tooltipStyle(p)}
              cursor={{ fill: p.grid, opacity: 0.4 }}
              formatter={(v, name) =>
                name === 'minutes' ? [dur(Number(v ?? 0)), 'stop time'] : [String(v ?? ''), 'occurrences']
              }
            />
            <Bar
              dataKey={isAlarmMode ? 'count' : 'minutes'}
              maxBarSize={18}
              radius={[0, 4, 4, 0]}
              isAnimationActive={false}
              onClick={(entry: { payload?: ParetoItem }) => {
                const k = entry?.payload?.key
                if (k && !isAlarmMode) setSelected(k === selected ? null : k)
              }}
              cursor={isAlarmMode ? undefined : 'pointer'}
            >
              {items.map((it) => (
                <Cell
                  key={it.key}
                  fill={isAlarmMode ? p.downtime : barColor(it)}
                  opacity={selected && it.key !== selected ? 0.35 : 1}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="card">
        <h3>Breakdown{selected ? ` — ${selected}` : ''} <InfoDot id="breakdown" /></h3>
        <p className="sub">
          {selected
            ? `Stop minutes per ${breakdown?.unit === 'day' ? 'day' : 'hour'} for the selected loss`
            : 'Select a loss bar on the left to see when it happened'}
        </p>
        <ResponsiveContainer width="100%" height={230}>
          <BarChart data={bdata} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
            <CartesianGrid stroke={p.grid} vertical={false} />
            <XAxis dataKey="label" tick={axisTick(p)} tickLine={false} axisLine={{ stroke: p.grid }} interval="preserveStartEnd" />
            <YAxis tick={axisTick(p)} tickLine={false} axisLine={false} />
            <Tooltip
              contentStyle={tooltipStyle(p)}
              cursor={{ fill: p.grid, opacity: 0.4 }}
              formatter={(v) => [dur(Number(v ?? 0)), 'stop time']}
            />
            <Bar dataKey="minutes" fill={p.downtime} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
