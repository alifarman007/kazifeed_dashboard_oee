import type { WaterfallStep } from '../api'
import { dur } from '../format'
import { usePalette } from '../theme'
import InfoDot from './InfoDot'

// Zone 4 of the mockup: time-accounting waterfall as horizontal bars,
// each step showing its loss tail; loss labels live in a fixed right column
// so they never overflow the track.

const LOSS_COLORS: Record<string, string> = {
  planned: 'var(--planned)',
  run: 'var(--downtime)',
  net: '#ec835a',
  productive: 'var(--quality)',
}

export default function WaterfallPanel({
  steps,
  note,
}: {
  steps: WaterfallStep[] | null
  note?: string
}) {
  const p = usePalette()
  if (!steps || steps.length === 0) return null
  const total = steps[0].minutes || 1

  return (
    <div className="card">
      <h3>Time accounting <InfoDot id="waterfall" /></h3>
      <p className="sub">Total time → planned → run → net run → fully productive{note ? ` · ${note}` : ''}</p>
      {steps.map((s) => {
        const wMain = Math.max(0, Math.min(100, (s.minutes / total) * 100))
        const lossMin = s.loss?.minutes ?? 0
        const wLoss = Math.max(0, Math.min(100 - wMain, (lossMin / total) * 100))
        return (
          <div className="wf-row wf-row3" key={s.key}>
            <div className="wf-label">
              {s.label}
              <br />
              <span className="dur">{dur(s.minutes)}</span>
            </div>
            <div className="wf-track">
              <div
                className="wf-main"
                style={{ width: `${wMain}%`, background: p.accent }}
                title={`${s.label}: ${dur(s.minutes)}`}
              />
              {s.loss && lossMin > 0.5 && (
                <div
                  className="wf-loss"
                  style={{
                    left: `calc(${wMain}% + 2px)`,
                    width: `calc(${wLoss}% - 2px)`,
                    background: LOSS_COLORS[s.key] ?? 'var(--noreason)',
                  }}
                  title={`${s.loss.label}: ${dur(lossMin)}`}
                />
              )}
            </div>
            <div className="wf-losscol">
              {s.loss ? (
                <>
                  <span
                    className="dotkey"
                    style={{ background: LOSS_COLORS[s.key] ?? 'var(--noreason)' }}
                  />{' '}
                  {s.loss.label} · <b>{dur(lossMin)}</b>
                </>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
