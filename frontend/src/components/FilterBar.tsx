import { useEffect, useRef, useState } from 'react'
import type { Filters } from '../api'
import { daysAgoStr, todayStr } from '../format'
import InfoDot from './InfoDot'

export interface FilterState {
  preset: string
  start: string
  end: string
  shift: string | null
  recipes: string[]
}

export const PRESETS: { key: string; label: string; days?: number }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last7', label: 'Last 7 days', days: 7 },
  { key: 'last15', label: 'Last 15 days', days: 15 },
  { key: 'last30', label: 'Last 30 days', days: 30 },
  { key: 'month', label: 'This month' },
  { key: 'quarter', label: 'This quarter' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Custom range' },
]

export function presetRange(key: string): { start: string; end: string } {
  const today = todayStr()
  if (key === 'today') return { start: today, end: today }
  if (key === 'yesterday') return { start: daysAgoStr(1), end: daysAgoStr(1) }
  if (key === 'month') return { start: today.slice(0, 8) + '01', end: today }
  if (key === 'quarter') {
    const m = parseInt(today.slice(5, 7), 10)
    const qm = m - ((m - 1) % 3)
    return { start: `${today.slice(0, 5)}${String(qm).padStart(2, '0')}-01`, end: today }
  }
  if (key === 'year') return { start: today.slice(0, 5) + '01-01', end: today }
  const p = PRESETS.find((x) => x.key === key)
  if (p?.days) return { start: daysAgoStr(p.days - 1), end: today }
  return { start: today, end: today }
}

export default function FilterBar({
  filters,
  state,
  onChange,
}: {
  filters: Filters | null
  state: FilterState
  onChange: (s: FilterState) => void
}) {
  const [skuOpen, setSkuOpen] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setSkuOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const setPreset = (preset: string) => {
    if (preset === 'custom') onChange({ ...state, preset })
    else onChange({ ...state, preset, ...presetRange(preset) })
  }

  const toggleRecipe = (name: string) => {
    const has = state.recipes.includes(name)
    onChange({
      ...state,
      recipes: has ? state.recipes.filter((r) => r !== name) : [...state.recipes, name],
    })
  }

  return (
    <div className="filterbar">
      <select value={state.preset} onChange={(e) => setPreset(e.target.value)} aria-label="Date range preset">
        {PRESETS.map((p) => (
          <option key={p.key} value={p.key}>
            {p.label}
          </option>
        ))}
      </select>

      {state.preset === 'custom' && (
        <>
          <input
            type="date"
            value={state.start}
            max={state.end}
            onChange={(e) => onChange({ ...state, start: e.target.value })}
            aria-label="Start date"
          />
          <span className="note">to</span>
          <input
            type="date"
            value={state.end}
            min={state.start}
            onChange={(e) => onChange({ ...state, end: e.target.value })}
            aria-label="End date"
          />
        </>
      )}

      <select
        value={state.shift ?? ''}
        onChange={(e) => onChange({ ...state, shift: e.target.value || null })}
        aria-label="Shift"
      >
        <option value="">All shifts</option>
        {(filters?.shifts ?? []).map((s) => (
          <option key={s.name} value={s.name}>
            {s.name} ({s.start}–{s.end})
          </option>
        ))}
      </select>

      <div className="sku-filter" ref={popRef}>
        <button className="btn" onClick={() => setSkuOpen(!skuOpen)}>
          {state.recipes.length === 0 ? 'All SKUs' : `${state.recipes.length} SKU selected`} ▾
        </button>
        {skuOpen && (
          <div className="sku-pop">
            <label>
              <input
                type="checkbox"
                checked={state.recipes.length === 0}
                onChange={() => onChange({ ...state, recipes: [] })}
              />
              All SKUs
            </label>
            {(filters?.recipes ?? []).slice(0, 40).map((r) => (
              <label key={r.name}>
                <input
                  type="checkbox"
                  checked={state.recipes.includes(r.name)}
                  onChange={() => toggleRecipe(r.name)}
                />
                {r.name}
                <span className="note" style={{ marginLeft: 'auto' }}>
                  {r.batches.toLocaleString()}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="spacer" />
      {filters && (
        <span className="chip" title="Configured OEE model parameters">
          cycle {filters.model.ideal_cycle_min}m · stop &gt;{filters.model.stop_threshold_min}m · tol{' '}
          {filters.model.dosing_tolerance_pct}%
        </span>
      )}
      <InfoDot id="filters" />
    </div>
  )
}
