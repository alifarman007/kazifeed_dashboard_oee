import { useEffect, useState } from 'react'
import type { LossRow } from '../api'
import { getJSON, qs, type WindowParams } from '../api'
import { useFetch } from '../hooks'
import { dur } from '../format'
import InfoDot from './InfoDot'

// Zone 6: detail list of stops with reason info, search, paging, CSV export.

export default function LossTable({ win }: { win: WindowParams }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [exporting, setExporting] = useState(false)
  const pageSize = 15

  // a page number from a previous (larger) window would land past the end
  useEffect(() => {
    setPage(1)
  }, [win.start, win.end])

  const url = `/api/losses/table?${qs(win, {
    page,
    page_size: pageSize,
    ...(search ? { search } : {}),
  })}`
  const { data } = useFetch<{ total: number; rows: LossRow[] }>(url)

  const rows = data?.rows ?? []
  const total = data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / pageSize))

  const exportCsv = async () => {
    // export the WHOLE window, not just the visible page
    setExporting(true)
    try {
      const all: LossRow[] = []
      for (let pg = 1; pg <= 40; pg++) {
        const d = await getJSON<{ total: number; rows: LossRow[] }>(
          `/api/losses/table?${qs(win, {
            page: pg,
            page_size: 500,
            ...(search ? { search } : {}),
          })}`,
        )
        all.push(...d.rows)
        if (all.length >= d.total || d.rows.length === 0) break
      }
      const header = 'reason_code,loss,category,equipment,site_reason,start,end,duration_min,alarms\n'
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
      const body = all
        .map((r) =>
          [r.reason_code, r.loss, r.category, r.equipment, r.site_reason, r.start, r.end, r.duration_min, r.alarm_count]
            .map(esc)
            .join(','),
        )
        .join('\n')
      const blob = new Blob([header + body], { type: 'text/csv' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `losses_${win.start}_${win.end}.csv`
      a.click()
      URL.revokeObjectURL(a.href)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="card">
      <div className="toolbar">
        <h3 style={{ marginRight: "auto" }}>Loss detail <InfoDot id="table" /></h3>
        <input
          type="text"
          placeholder="Search reason / category / equipment…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <button className="btn" onClick={exportCsv} disabled={exporting}>
          {exporting ? 'Exporting…' : '⬇ Export CSV'}
        </button>
      </div>
      <table className="data">
        <thead>
          <tr>
            <th>Code</th>
            <th>Loss</th>
            <th>Category</th>
            <th>Equipment</th>
            <th>Site reason</th>
            <th>Start</th>
            <th>End</th>
            <th style={{ textAlign: 'right' }}>Duration</th>
            <th style={{ textAlign: 'right' }}>Alarms</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.start}-${i}`}>
              <td>{r.reason_code ?? '—'}</td>
              <td>
                <span
                  className="pill"
                  style={{
                    color:
                      r.loss === 'Availability Loss'
                        ? 'var(--downtime)'
                        : r.loss === 'Schedule Loss'
                          ? 'var(--planned)'
                          : 'var(--muted)',
                  }}
                >
                  {r.loss}
                </span>
              </td>
              <td>{r.category}</td>
              <td>{r.equipment}</td>
              <td style={{ color: 'var(--ink)' }}>
                {r.site_reason}
                {r.ongoing ? ' · ongoing' : ''}
              </td>
              <td className="num">{r.start.slice(5, 16)}</td>
              <td className="num">{r.end.slice(5, 16)}</td>
              <td className="num">{dur(r.duration_min)}</td>
              <td className="num">{r.alarm_count}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className="note">
                No stops in the selected window.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="toolbar" style={{ marginTop: 10, marginBottom: 0 }}>
        <span className="note">
          {total} stops · page {page} / {pages}
        </span>
        <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          ← Prev
        </button>
        <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next →
        </button>
      </div>
    </div>
  )
}
