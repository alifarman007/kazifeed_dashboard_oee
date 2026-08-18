// Client-side mirror of the backend's shift-interval expansion, used to focus
// the timeline and stop list on the selected shift.
import type { Interval } from './components/TimelineStrip'

function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}

/** Concrete [start,end) intervals of `shift` inside [startDate, endDate]
 * (dates inclusive). Handles shifts that cross midnight, exactly like the
 * backend's _daily_intervals. Empty array = no shift filter (whole window). */
export function shiftIntervals(
  startDate: string,
  endDate: string,
  shift: { start: string; end: string } | null | undefined,
): Interval[] {
  if (!shift) return []
  const winStart = `${startDate} 00:00:00`
  const winEnd = `${addDays(endDate, 1)} 00:00:00`
  const out: Interval[] = []
  let day = addDays(startDate, -1)
  const last = endDate
  while (day <= last) {
    const s = `${day} ${shift.start}:00`
    let e = `${day} ${shift.end}:00`
    if (e <= s) e = `${addDays(day, 1)} ${shift.end}:00`
    const lo = s > winStart ? s : winStart
    const hi = e < winEnd ? e : winEnd
    if (lo < hi) out.push({ start: lo, end: hi })
    day = addDays(day, 1)
  }
  return out
}
