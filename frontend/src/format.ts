// Display helpers. All backend datetimes are naive plant-local
// 'YYYY-MM-DD HH:MM:SS' strings — we format them textually and never run
// them through Date() timezone conversion.

export function hm(dt: string): string {
  return dt.slice(11, 16)
}

export function dayLabel(dt: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const m = parseInt(dt.slice(5, 7), 10)
  return `${months[m - 1]} ${parseInt(dt.slice(8, 10), 10)}`
}

export function bucketLabel(dt: string, unit: string): string {
  return unit === 'hour' ? hm(dt) : dayLabel(dt)
}

export function dur(minutes: number | null | undefined): string {
  if (minutes == null) return '—'
  const m = Math.round(minutes)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const rest = m % 60
  if (h < 24) return rest ? `${h}h ${String(rest).padStart(2, '0')}m` : `${h}h`
  const d = Math.floor(h / 24)
  return `${d}d ${h % 24}h`
}

export function pct(v: number | null | undefined): string {
  return v == null ? '—' : `${v.toFixed(1)}%`
}

export function num(v: number | null | undefined, digits = 0): string {
  if (v == null) return '—'
  return v.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function todayStr(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function daysAgoStr(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
