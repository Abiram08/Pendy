import { useCallback, useEffect, useState } from 'react'

export interface Activity {
  at: number
  text: string
}

const KEY = 'pendy.activity.v1'
const SEEN = 'pendy.activity.seen'

/** A log of what Pendy did on its own: routines, reminders it set, drafts it prepared. */
export function useActivity() {
  const [entries, setEntries] = useState<Activity[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Activity[]
    } catch {
      return []
    }
  })
  const [lastSeen] = useState(() => Number(localStorage.getItem(SEEN) ?? 0))

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-100)))
  }, [entries])

  const log = useCallback((text: string) => setEntries((e) => [...e, { at: Date.now(), text }]), [])
  const markSeen = useCallback(() => localStorage.setItem(SEEN, String(Date.now())), [])

  return { entries, log, lastSeen, markSeen }
}
