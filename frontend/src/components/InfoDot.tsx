import { useEffect, useRef, useState } from 'react'
import { INFO } from '../info'

/** Small "i" button that pops the client-requirement text (from
 * Dashboard.odg) for the card it sits in, plus how we compute it here. */
export default function InfoDot({ id }: { id: keyof typeof INFO }) {
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<'left' | 'right'>('left')
  const wrapRef = useRef<HTMLSpanElement>(null)
  const entry = INFO[id]

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  if (!entry) return null

  const toggle = () => {
    if (!open && wrapRef.current) {
      const x = wrapRef.current.getBoundingClientRect().x
      setSide(x > window.innerWidth * 0.55 ? 'right' : 'left')
    }
    setOpen(!open)
  }

  return (
    <span className="infowrap" ref={wrapRef}>
      <button
        className="infodot"
        onClick={toggle}
        aria-label={`About: ${entry.title}`}
        aria-expanded={open}
        title="What is this?"
      >
        i
      </button>
      {open && (
        <div className={`info-pop ${side}`} role="dialog" aria-label={entry.title}>
          <h4>{entry.title}</h4>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
            From the client requirement (Dashboard.odg):
          </div>
          <ul>
            {entry.requirement.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          {entry.impl && <div className="impl">How it works here: {entry.impl}</div>}
        </div>
      )}
    </span>
  )
}
