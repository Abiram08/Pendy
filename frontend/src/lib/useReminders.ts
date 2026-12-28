import { useEffect, useRef } from 'react'
import { playBase64, postJSON } from './api'
import { readyToSend } from './apply'
import type { Task } from './store'

interface Deps {
  tasks: Task[]
  lang: string
  update: (id: string, patch: Partial<Task>) => void
  flash: (text: string) => void
  /** The server sends push or email too, so stay quiet unless this page is on screen. */
  remembered: boolean
  /** A due reminder on a ready application opens its send sprint. */
  onSendDue: (t: Task) => void
}

/** Spoken reminders while the page is open. Ones missed in the last 6 hours fire on load; older ones are dropped. */
export function useReminders(deps: Deps) {
  const ref = useRef(deps)
  ref.current = deps

  useEffect(() => {
    async function fire(t: Task) {
      const { lang, update, flash, onSendDue, remembered } = ref.current
      update(t.id, { reminded: t.remindAt })
      if (Date.now() - new Date(t.remindAt!).getTime() > 6 * 3600000) return
      if (remembered && (document.hidden || Date.now() - new Date(t.remindAt!).getTime() > 90000)) return
      const ready = readyToSend(t)
      if (ready) onSendDue(t)
      flash(`Time for: ${t.title}`)
      try {
        const r = await postJSON<{ text: string; audio: string }>('/api/remind', {
          title: t.title,
          step: ready ? 'It is all ready. Open Pendy and press Send it, five minutes.' : (t.firstStep ?? ''),
          reward: '',
          lang: t.lang ?? lang,
        })
        playBase64(r.audio)
        flash(r.text)
      } catch {
        /* the visual reminder already showed */
      }
    }

    const timers = deps.tasks
      .filter((t) => t.remindAt && !t.done && t.reminded !== t.remindAt)
      .map((t) => {
        const ms = new Date(t.remindAt!).getTime() - Date.now()
        return ms > 86400000 ? 0 : window.setTimeout(() => void fire(t), Math.max(ms, 1500))
      })
    return () => timers.forEach(clearTimeout)
  }, [deps.tasks])
}
