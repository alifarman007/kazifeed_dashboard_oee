// Downtime reason entry — FRONTEND-ONLY PREVIEW.
// Entries are stored in this browser's localStorage so the flow can be
// evaluated before a real API + table is built. Nothing here touches the
// backend; the dashboard/report tabs still show DB truth only.
import { useSyncExternalStore } from 'react'

export type LossType =
  | 'Availability Loss'
  | 'Performance Loss'
  | 'Quality Loss'
  | 'Schedule Loss'
  | 'Unavoidable Loss'

export interface Suggestion {
  reason: string
  loss: LossType
  category: string
  sub: string
}

/** Structured like the client's mockup table:
 *  Loss → Loss Category → Loss Sub Category → Site Reason. */
export const CATALOG: { group: string; loss: LossType; items: Suggestion[] }[] = [
  {
    group: 'Machine / equipment',
    loss: 'Availability Loss',
    items: [
      { reason: 'Mixer breakdown', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Mechanical' },
      { reason: 'Conveyor / elevator breakdown', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Mechanical' },
      { reason: 'Hammer mill / grinder problem', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Mechanical' },
      { reason: 'Gate / slide open-close fault', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Mechanical' },
      { reason: 'Bin high level / blockage', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Operational' },
      { reason: 'Dosing / scale problem', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Instrument' },
      { reason: 'Motor trip / overload', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Electrical' },
      { reason: 'Pneumatic / compressor issue', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Mechanical' },
      { reason: 'Boiler / steam issue', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Utility' },
    ],
  },
  {
    group: 'Supply / utility',
    loss: 'Availability Loss',
    items: [
      { reason: 'Raw material shortage', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Material' },
      { reason: 'Waiting for raw material intake', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Material' },
      { reason: 'Power failure / load shedding', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Utility' },
      { reason: 'Operator not available', loss: 'Availability Loss', category: 'Unplanned Stop', sub: 'Operational' },
    ],
  },
  {
    group: 'Planned',
    loss: 'Schedule Loss',
    items: [
      { reason: 'Meal break', loss: 'Schedule Loss', category: 'Planned Stop', sub: 'Break' },
      { reason: 'Prayer break', loss: 'Schedule Loss', category: 'Planned Stop', sub: 'Break' },
      { reason: 'Shift handover', loss: 'Schedule Loss', category: 'Planned Stop', sub: 'Break' },
      { reason: 'Planned maintenance', loss: 'Schedule Loss', category: 'Planned Stop', sub: 'Maintenance' },
      { reason: 'Plant flushing / cleaning', loss: 'Schedule Loss', category: 'Planned Stop', sub: 'Changeover' },
      { reason: 'Product changeover', loss: 'Schedule Loss', category: 'Planned Stop', sub: 'Changeover' },
    ],
  },
  {
    group: 'Unavoidable',
    loss: 'Unavoidable Loss',
    items: [
      { reason: 'No production order / no demand', loss: 'Unavoidable Loss', category: 'No Demand', sub: 'Planning' },
      { reason: 'Holiday / weekend', loss: 'Unavoidable Loss', category: 'Holiday', sub: 'Calendar' },
    ],
  },
  {
    group: 'Speed / quality',
    loss: 'Performance Loss',
    items: [
      { reason: 'Slow cycle / operator delay', loss: 'Performance Loss', category: 'Small Stop', sub: 'Speed Loss' },
      { reason: 'Minor stoppage', loss: 'Performance Loss', category: 'Small Stop', sub: 'Speed Loss' },
      { reason: 'Quality hold / re-dosing', loss: 'Quality Loss', category: 'Rework', sub: 'Operational' },
    ],
  },
]

export const LOSS_TYPES: LossType[] = [
  'Availability Loss',
  'Performance Loss',
  'Quality Loss',
  'Schedule Loss',
  'Unavoidable Loss',
]

export const CATEGORY_OPTIONS: Record<LossType, string[]> = {
  'Availability Loss': ['Unplanned Stop', 'Breakdown', 'Material', 'Utility'],
  'Performance Loss': ['Small Stop', 'Slow Cycle'],
  'Quality Loss': ['Rework', 'Startup Waste'],
  'Schedule Loss': ['Planned Stop', 'Break', 'Maintenance', 'Changeover'],
  'Unavoidable Loss': ['No Demand', 'Holiday'],
}

export const SUB_OPTIONS = [
  'Mechanical',
  'Electrical',
  'Instrument',
  'Operational',
  'Material',
  'Utility',
  'Break',
  'Maintenance',
  'Changeover',
  'Speed Loss',
  'Planning',
  'Calendar',
  'Other',
]

export interface ReasonEntry {
  stopStart: string // key — the stop's TRUE (unclipped) start; stable while a stop is ongoing
  stopEnd: string // snapshot at save time — display code prefers the live stop when available
  durationMin: number // snapshot at save time (see above)
  reason: string
  loss: LossType
  category: string
  sub: string
  note: string
  operator: string
  custom: boolean // true when typed under "Other"
  savedAt: string
}

const KEY = 'oee-downtime-reasons'
const RECENT_KEY = 'oee-recent-reasons'

let _entries: Record<string, ReasonEntry> = load()
let _recent: string[] = loadRecent()
const _listeners = new Set<() => void>()

function load(): Record<string, ReasonEntry> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}')
  } catch {
    return {}
  }
}
function loadRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
  } catch {
    return []
  }
}
function emit() {
  _listeners.forEach((l) => l())
}

// Another tab (e.g. the wall display) may have written since we loaded, so
// every write re-reads the store first instead of clobbering it with our copy.
export function saveEntry(e: ReasonEntry): void {
  _entries = { ...load(), [e.stopStart]: e }
  localStorage.setItem(KEY, JSON.stringify(_entries))
  if (e.custom && e.reason.trim()) {
    _recent = [e.reason.trim(), ...loadRecent().filter((r) => r !== e.reason.trim())].slice(0, 8)
    localStorage.setItem(RECENT_KEY, JSON.stringify(_recent))
  }
  emit()
}

export function deleteEntry(stopStart: string): void {
  const next = load()
  delete next[stopStart]
  _entries = next
  localStorage.setItem(KEY, JSON.stringify(_entries))
  emit()
}

// pick up writes made by other tabs of this app
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY || ev.key === RECENT_KEY || ev.key === null) {
      _entries = load()
      _recent = loadRecent()
      emit()
    }
  })
}

export function clearAll(): void {
  _entries = {}
  localStorage.setItem(KEY, '{}')
  emit()
}

export function useReasonEntries(): Record<string, ReasonEntry> {
  return useSyncExternalStore(
    (cb) => {
      _listeners.add(cb)
      return () => _listeners.delete(cb)
    },
    () => _entries,
  )
}

export function useRecentReasons(): string[] {
  return useSyncExternalStore(
    (cb) => {
      _listeners.add(cb)
      return () => _listeners.delete(cb)
    },
    () => _recent,
  )
}

/** Turn a saved loss type into the timeline colour class. */
export function timelineTypeFor(loss: LossType): 'planned' | 'downtime' {
  return loss === 'Schedule Loss' || loss === 'Unavoidable Loss' ? 'planned' : 'downtime'
}
