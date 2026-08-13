import type { Live } from '../api'
import { dur, hm, num } from '../format'
import InfoDot from './InfoDot'

export default function LiveStrip({ live }: { live: Live | null }) {
  if (!live) return null
  const stateColor =
    live.state === 'running' ? 'var(--running)' : live.state === 'stopped' ? 'var(--downtime)' : 'var(--muted)'
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>
          <span className="statusdot" style={{ background: stateColor }} />
          {live.state === 'running' ? 'Mixer running' : live.state === 'stopped' ? 'Mixer stopped' : 'State unknown'}
          <InfoDot id="live" />
        </div>
        {live.last_batch && (
          <div className="note">
            Last batch <b style={{ color: 'var(--ink)' }}>{live.last_batch.recipe_name}</b> at{' '}
            {hm(live.last_batch.dt)} ({dur(live.minutes_since_last_batch)} ago)
          </div>
        )}
        <div className="note">
          Today: <b style={{ color: 'var(--ink)' }}>{num(live.batches_today)}</b> batches
        </div>
        {(live.demand ?? []).map((d) => (
          <div className="note" key={d.id}>
            Order: {d.recipe} —{' '}
            <b style={{ color: 'var(--ink)' }}>
              {num(d.finished)} / {num(d.total)} t
            </b>
          </div>
        ))}
        <div style={{ marginLeft: 'auto' }} className="note">
          {live.sync.source_ok ? (
            <span className="chip ok">SCADA link OK · synced {live.sync.last_sync?.slice(11, 19) ?? ''}</span>
          ) : (
            <span className="chip err">SCADA link down — showing mirrored history</span>
          )}
        </div>
      </div>
    </div>
  )
}
