import { useEffect, useRef, useState } from 'react'
import { getJSON } from './api'

/** Fetch JSON from `url`, refetching when the url changes and (optionally)
 * polling every `pollMs`. Keeps the previous data while reloading so the UI
 * doesn't flash. */
export function useFetch<T>(url: string | null, pollMs?: number) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    if (!url) return
    let cancelled = false
    const mySeq = ++seq.current

    const load = async () => {
      setLoading(true)
      try {
        const d = await getJSON<T>(url)
        if (!cancelled && seq.current === mySeq) {
          setData(d)
          setError(null)
        }
      } catch (e) {
        if (!cancelled && seq.current === mySeq) setError(String(e))
      } finally {
        if (!cancelled && seq.current === mySeq) setLoading(false)
      }
    }

    load()
    let timer: number | undefined
    if (pollMs) timer = window.setInterval(load, pollMs)
    return () => {
      cancelled = true
      if (timer) window.clearInterval(timer)
    }
  }, [url, pollMs])

  return { data, error, loading }
}
