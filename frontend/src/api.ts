// API layer: typed fetchers for the FastAPI backend.

export interface Window_ {
  start: string
  end: string
  shift: string | null
  recipes: string[]
}

export interface Summary {
  window: Window_ & { effective_end: string }
  availability: number | null
  performance: number | null
  quality: number | null
  oee: number | null
  batches: number
  good_batches: number
  bad_batches: number
  tonnes: number
  set_tonnes: number
  abs_dev_kg: number
  hand_lines: number
  dosing_coverage: number
  time: {
    total_min: number
    break_min: number
    planned_min: number
    downtime_min: number
    noreason_min: number
    run_min: number
    ideal_min: number
  }
  source_ok: boolean
}

export interface HourlyBucket {
  bucket: string
  unit: string
  availability: number | null
  performance: number | null
  quality: number | null
  oee: number | null
  batches: number
  tonnes: number
  downtime_min: number
}

export interface Sku {
  recipe: string
  batches: number
  tonnes: number
  set_tonnes: number
  good_batches: number
  bad_batches: number
  accuracy: number | null
  performance: number | null
  median_cycle_min: number | null
  last_batch: string
}

export interface SpeedRow {
  bucket: string
  batches: number
  tonnes: number
  [recipe: string]: string | number
}

export interface TimelineSegment {
  start: string
  end: string
  type: 'running' | 'downtime' | 'planned' | 'noreason'
  label: string
  alarm_count?: number
}

export interface Timeline {
  start: string
  end: string
  segments: TimelineSegment[]
  batches: { dt: string; recipe: string | null }[]
}

export interface WaterfallStep {
  key: string
  label: string
  minutes: number
  loss: { label: string; minutes: number } | null
}

export interface ParetoItem {
  key: string
  minutes?: number
  stops?: number
  alarms?: number
  count?: number
  kind?: string
  category?: string
  code?: number
}

export interface LossRow {
  reason_code: number | null
  loss: string
  category: string
  equipment: string
  site_reason: string
  start: string
  end: string
  duration_min: number
  alarm_count: number
  ongoing: boolean
}

export interface Filters {
  date_min: string | null
  date_max: string | null
  recipes: { name: string; batches: number; last: string }[]
  shifts: { name: string; start: string; end: string }[]
  planned_breaks: { label: string; start: string; end: string }[]
  model: {
    ideal_cycle_min: number
    stop_threshold_min: number
    dosing_tolerance_pct: number
  }
}

export interface Live {
  now: string
  state: 'running' | 'stopped' | 'unknown'
  last_batch: { dt: string; recipe_name: string; batch_id: number } | null
  minutes_since_last_batch: number | null
  batches_today: number
  demand:
    | { id: number; recipe: string; total: number | null; finished: number | null }[]
    | null
  batchmon:
    | { location: string; schedule_id: number; current_batch: number; total_batches: number }[]
    | null
  live_error: string | null
  recent_alarms: { occur: string; msg: string; code: number | null }[]
  sync: {
    initial_sync_done: boolean
    last_sync: string | null
    last_error: string | null
    batches: number
    alarms: number
    source_ok: boolean
  }
}

export interface Report {
  summary: Summary
  waterfall: { steps: WaterfallStep[]; note: string }
  daily: {
    date: string
    availability: number | null
    performance: number | null
    quality: number | null
    oee: number | null
    batches: number
    tonnes: number
    downtime_min: number
  }[]
  shifts: {
    shift: string
    availability: number | null
    performance: number | null
    quality: number | null
    oee: number | null
    batches: number
    tonnes: number
    downtime_min: number
  }[]
  daily_shifts: {
    date: string
    shift: string
    availability: number | null
    performance: number | null
    quality: number | null
    oee: number | null
  }[]
  pareto: { items: ParetoItem[] }
  skus: Sku[]
}

export interface WindowParams {
  start: string
  end: string
  shift?: string | null
  recipes?: string[]
}

export function qs(p: WindowParams, extra?: Record<string, string | number>): string {
  const u = new URLSearchParams()
  u.set('start', p.start)
  u.set('end', p.end)
  if (p.shift) u.set('shift', p.shift)
  if (p.recipes && p.recipes.length) u.set('recipes', p.recipes.join('|'))
  if (extra) for (const [k, v] of Object.entries(extra)) u.set(k, String(v))
  return u.toString()
}

export async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return r.json() as Promise<T>
}
