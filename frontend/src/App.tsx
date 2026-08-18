import { useEffect, useMemo, useRef, useState } from 'react'
import {
  qs,
  type Filters,
  type HourlyBucket,
  type Live,
  type ParetoItem,
  type Report,
  type Sku,
  type SpeedRow,
  type Summary,
  type Timeline,
  type WaterfallStep,
  type WindowParams,
} from './api'
import { useFetch } from './hooks'
import { hm, todayStr } from './format'
import { useTheme } from './theme'
import FilterBar, { presetRange, type FilterState } from './components/FilterBar'
import LiveStrip from './components/LiveStrip'
import OeePanel from './components/OeePanel'
import TimelineStrip from './components/TimelineStrip'
import SkuPanel from './components/SkuPanel'
import WaterfallPanel from './components/WaterfallPanel'
import LossPanel from './components/LossPanel'
import LossTable from './components/LossTable'
import ReportView from './components/ReportView'
import InputView from './components/InputView'
import { shiftIntervals } from './shifts'

type ParetoMode = 'loss' | 'category' | 'equipment' | 'alarms'
type Tab = 'dashboard' | 'report' | 'input'
const tabFromHash = (): Tab =>
  window.location.hash === '#report' ? 'report' : window.location.hash === '#input' ? 'input' : 'dashboard'

function AlarmBell({ live }: { live: Live | null }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const alarms = live?.recent_alarms ?? []
  const nowMs = live ? new Date(live.now.replace(' ', 'T')).getTime() : 0
  const recent = alarms.filter(
    (a) => nowMs - new Date(a.occur.replace(' ', 'T')).getTime() < 3600e3,
  ).length

  return (
    <div className="bellwrap" ref={wrapRef}>
      <button className="bellbtn" onClick={() => setOpen(!open)} aria-label="Recent alarms" title="Recent alarms">
        🔔{recent > 0 && <span className="cnt">{recent}</span>}
      </button>
      {open && (
        <div className="bell-pop">
          <div className="note" style={{ padding: '2px 8px 6px' }}>
            Latest SCADA alarms
          </div>
          {alarms.map((a, i) => (
            <div className="al" key={i}>
              <span>{a.msg}</span>
              <time>{a.occur.slice(5, 10)} {hm(a.occur)}</time>
            </div>
          ))}
          {alarms.length === 0 && <div className="al">No alarms recorded.</div>}
        </div>
      )}
    </div>
  )
}

export default function App() {
  const [tab, setTabState] = useState<Tab>(() => tabFromHash())
  const setTab = (t: Tab) => {
    setTabState(t)
    window.location.hash = t === 'dashboard' ? '' : `#${t}`
  }
  // keep the tab in sync with browser Back/Forward and manual URL edits
  useEffect(() => {
    const onHash = () => setTabState(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const [fs, setFs] = useState<FilterState>({
    preset: 'today',
    ...presetRange('today'),
    shift: null,
    recipes: [],
  })
  const [paretoMode, setParetoMode] = useState<ParetoMode>('loss')
  const [theme, setTheme] = useTheme()

  // Roll relative presets over at midnight — without this a wall dashboard
  // opened yesterday keeps polling yesterday's window forever.
  useEffect(() => {
    const id = window.setInterval(() => {
      setFs((cur) => {
        if (cur.preset === 'custom') return cur
        const r = presetRange(cur.preset)
        return r.start === cur.start && r.end === cur.end ? cur : { ...cur, ...r }
      })
    }, 60000)
    return () => window.clearInterval(id)
  }, [])

  const win: WindowParams = useMemo(
    () => ({ start: fs.start, end: fs.end, shift: fs.shift, recipes: fs.recipes }),
    [fs],
  )
  const winNoRecipes: WindowParams = useMemo(
    () => ({ start: fs.start, end: fs.end, shift: fs.shift }),
    [fs],
  )
  // local plant date, NOT toISOString() (which is UTC and would stop polling
  // between local midnight and UTC midnight)
  const isToday = fs.end >= todayStr()
  const poll = isToday ? 60000 : undefined

  const { data: filters } = useFetch<Filters>('/api/filters')
  const { data: live } = useFetch<Live>('/api/live', 15000)
  const { data: summary, error: summaryError } = useFetch<Summary>(
    `/api/summary?${qs(win)}`,
    poll,
  )
  const { data: hourly } = useFetch<{ unit: string; buckets: HourlyBucket[] }>(
    tab === 'dashboard' ? `/api/oee/hourly?${qs(win)}` : null,
    poll,
  )
  const { data: timeline } = useFetch<Timeline>(
    tab === 'dashboard' || tab === 'input' ? `/api/timeline?${qs({ start: fs.start, end: fs.end })}` : null,
    poll,
  )
  // selected-shift intervals, used to focus the timeline + the Input tab's stop list
  const focus = useMemo(() => {
    const sh = filters?.shifts.find((x) => x.name === fs.shift) ?? null
    return shiftIntervals(fs.start, fs.end, sh)
  }, [filters, fs.shift, fs.start, fs.end])
  const { data: skus } = useFetch<{ skus: Sku[]; dosing_coverage: number }>(
    tab === 'dashboard' ? `/api/skus?${qs(winNoRecipes)}` : null,
    poll,
  )
  const { data: speed } = useFetch<{ unit: string; recipes: string[]; series: SpeedRow[] }>(
    tab === 'dashboard' ? `/api/speed?${qs(winNoRecipes)}` : null,
    poll,
  )
  const { data: waterfall } = useFetch<{ steps: WaterfallStep[]; note: string }>(
    tab === 'dashboard' ? `/api/waterfall?${qs(win)}` : null,
    poll,
  )
  const { data: pareto } = useFetch<{ items: ParetoItem[] }>(
    tab === 'dashboard'
      ? `/api/losses/pareto?${qs({ start: fs.start, end: fs.end }, { mode: paretoMode })}`
      : null,
    poll,
  )
  const { data: report } = useFetch<Report>(
    tab === 'report' ? `/api/report?${qs({ start: fs.start, end: fs.end })}` : null,
  )

  const syncing = live && !live.sync.initial_sync_done

  return (
    <>
      <div className="topbar">
        <div className="brand">
          KAZI FEED <span>OEE</span>
        </div>
        <div className="tabs">
          <button className={`tab ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}>
            Dashboard
          </button>
          <button className={`tab ${tab === 'report' ? 'active' : ''}`} onClick={() => setTab('report')}>
            Report
          </button>
          <button className={`tab ${tab === 'input' ? 'active' : ''}`} onClick={() => setTab('input')}>
            Input
          </button>
        </div>
        <div className="top-right">
          <span className="note">Mixing line · VSCADA_3</span>
          <AlarmBell live={live} />
          <button
            className="bellbtn"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            aria-label="Toggle dark mode"
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          >
            {theme === 'light' ? '🌙' : '☀️'}
          </button>
        </div>
      </div>

      {syncing && (
        <div className="banner">
          First-time sync from the SCADA server is running ({live?.sync.batches ?? 0} batches,{' '}
          {live?.sync.alarms ?? 0} alarms so far) — data will appear shortly.
        </div>
      )}
      {summaryError && <div className="banner err-banner">API error: {summaryError}</div>}
      {summary && summary.dosing_coverage < 0.98 && (
        <div className="banner">
          Dosing detail covers {(summary.dosing_coverage * 100).toFixed(0)}% of the batches in this window
          (backfilling from the SCADA server) — quality figures may still adjust.
        </div>
      )}

      <FilterBar filters={filters} state={fs} onChange={setFs} />
      <LiveStrip live={live} />

      {tab === 'dashboard' ? (
        <div className="grid">
          <OeePanel summary={summary} hourly={hourly} />
          <TimelineStrip timeline={timeline} focus={focus} />
          <SkuPanel skus={skus} speed={speed} />
          <WaterfallPanel steps={waterfall?.steps ?? null} note={waterfall?.note} />
          <LossPanel win={{ start: fs.start, end: fs.end }} pareto={pareto} mode={paretoMode} onMode={setParetoMode} />
          <LossTable win={{ start: fs.start, end: fs.end }} />
        </div>
      ) : tab === 'report' ? (
        <ReportView report={report} />
      ) : (
        <InputView
          timeline={timeline}
          focus={focus}
          start={fs.start}
          end={fs.end}
          poll={poll}
          windowLabel={`${fs.start}_${fs.end}`}
        />
      )}

      <p className="note" style={{ marginTop: 18 }}>
        Quality is a dosing-accuracy proxy (target vs actual kg per batch) — the SCADA records no
        reject/rework data. Stops are inferred from gaps between batch completions and labelled by the
        alarms recorded during the stop; the SCADA does not store per-alarm durations. Shift times and
        model parameters are configurable in <code>backend/config.json</code>.
      </p>
    </>
  )
}
