// Chart colors for Recharts (which needs concrete values, not CSS vars).
// Values are the validated reference palette; dark steps are the same hues
// re-stepped for the dark surface (see dataviz skill references/palette.md).
// Theme is an explicit user toggle (light by default), persisted locally.
import { useSyncExternalStore } from 'react'

export interface Palette {
  availability: string
  performance: string
  quality: string
  accent: string
  running: string
  downtime: string
  planned: string
  noreason: string
  categorical: string[]
  ink: string
  ink2: string
  muted: string
  grid: string
  surface: string
}

const LIGHT: Palette = {
  availability: '#1baf7a',
  performance: '#2a78d6',
  quality: '#e87ba4',
  accent: '#2a78d6',
  running: '#0ca30c',
  downtime: '#d03b3b',
  planned: '#fab219',
  noreason: '#b6b4ac',
  categorical: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'],
  ink: '#0b0b0b',
  ink2: '#52514e',
  muted: '#898781',
  grid: '#e1e0d9',
  surface: '#fcfcfb',
}

const DARK: Palette = {
  ...LIGHT,
  availability: '#199e70',
  performance: '#3987e5',
  quality: '#d55181',
  accent: '#3987e5',
  noreason: '#55534d',
  categorical: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'],
  ink: '#ffffff',
  ink2: '#c3c2b7',
  muted: '#898781',
  grid: '#2c2c2a',
  surface: '#1a1a19',
}

export type Theme = 'light' | 'dark'

let _theme: Theme =
  (localStorage.getItem('oee-theme') as Theme | null) === 'dark' ? 'dark' : 'light'
const _listeners = new Set<() => void>()

export function initTheme(): void {
  document.documentElement.dataset.theme = _theme
}

export function setTheme(t: Theme): void {
  _theme = t
  localStorage.setItem('oee-theme', t)
  document.documentElement.dataset.theme = t
  _listeners.forEach((l) => l())
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const t = useSyncExternalStore(
    (cb) => {
      _listeners.add(cb)
      return () => _listeners.delete(cb)
    },
    () => _theme,
  )
  return [t, setTheme]
}

export function usePalette(): Palette {
  const [t] = useTheme()
  return t === 'dark' ? DARK : LIGHT
}

export const axisTick = (p: Palette) => ({ fontSize: 11, fill: p.muted })

export const tooltipStyle = (p: Palette) => ({
  backgroundColor: p.surface,
  border: `1px solid ${p.grid}`,
  borderRadius: 8,
  fontSize: 12.5,
  color: p.ink2,
})
