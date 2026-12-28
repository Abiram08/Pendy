import { useEffect, useRef } from 'react'
import { playBase64, postJSON, todayISO } from './api'
import { daysUntil } from './dates'
import { DEFAULT_ROUTINES, type Profile } from './profile'
import type { Task } from './store'
import { readyToSend, whatReady } from './apply'
import type { WinEntry } from './wins'

const RAN = 'pendy.routines.ran'

function ran(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(RAN) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

function markRan(name: string) {
  localStorage.setItem(RAN, JSON.stringify({ ...ran(), [name]: todayISO() }))
}

const nowHHMM = () => new Date().toTimeString().slice(0, 5)

function addDaysISO(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + n)
  return todayISO(d)
}

interface Deps {
  profile: Profile | null
  tasks: Task[]
  log: WinEntry[]
  lang: string
  update: (id: string, patch: Partial<Task>) => void
  note: (text: string) => void
  flash: (text: string) => void
}

/**
 * Pendy's routines, in the spirit of always-on agents: a morning briefing, an evening wrap-up and a deadline watch.
 * They run while the tab is open, and catch up on the first visit after their time.
 */
export function useRoutines(deps: Deps) {
  const ref = useRef(deps)
  ref.current = deps

  useEffect(() => {
    async function tick() {
      const { profile, tasks, log, lang, update, note, flash } = ref.current
      if (!profile) return
      const r = profile.routines ?? DEFAULT_ROUTINES
      const today = todayISO()
      const done = ran()
      const open = tasks.filter((t) => !t.done)

      // Deadline watch: applications due within 2 days get a reminder, without being asked.
      if (r.deadlineWatch) {
        for (const t of open) {
          const d = daysUntil(t.due)
          if (t.kind !== 'application' || d === null || d < 0 || d > 2 || t.remindAt) continue
          const when = d === 0 ? `${today}T${nowHHMM() < '17:00' ? '17:00' : '20:00'}` : `${addDaysISO(t.due!, -1)}T18:00`
          update(t.id, { remindAt: when })
          note(`Deadline watch: "${t.title}" is due ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : 'in 2 days'}, so I set a reminder.`)
        }
      }

      // Ready but not sent: the classic stall. After a day, Pendy books a five-minute send slot.
      for (const t of open) {
        if (!readyToSend(t) || !t.readyAt || Date.now() - t.readyAt < 20 * 3600000) continue
        if (t.remindAt && t.remindAt > `${today}T${nowHHMM()}`) continue
        if (t.remindAt && t.remindAt.slice(0, 10) === today) continue
        const when = nowHHMM() < '18:30' ? `${today}T19:00` : `${addDaysISO(today, 1)}T09:00`
        update(t.id, { remindAt: when })
        note(`${whatReady(t).replace(/^y/, 'Y')} has been ready since ${t.readyAt > Date.now() - 48 * 3600000 ? 'yesterday' : 'a while'}. I booked a five-minute send slot at ${when.slice(11)}${when.startsWith(today) ? ' today' : ' tomorrow'}.`)
      }

      const soon = open
        .filter((t) => {
          const d = daysUntil(t.due)
          return d !== null && d >= 0 && d <= 3
        })
        .map((t) => `${t.title} (due ${t.due})`)

      if (r.morning && nowHHMM() >= r.morning && done.morning !== today) {
        markRan('morning')
        const dueToday = open.filter((t) => t.due && t.due <= today).map((t) => t.title)
        try {
          const b = await postJSON<{ text: string; audio: string }>('/api/briefing', {
            kind: 'morning',
            due_today: dueToday,
            soon,
            lang,
          })
          playBase64(b.audio)
          flash(b.text)
          note(`Morning briefing: ${b.text}`)
        } catch {
          note('Morning briefing skipped: Pendy could not reach Sarvam.')
        }
      }

      if (r.evening && nowHHMM() >= r.evening && done.evening !== today) {
        markRan('evening')
        // Roll today's unfinished practice to tomorrow, so nothing silently goes overdue.
        const roll = open.filter((t) => (t.kind === 'coding' || t.kind === 'concept') && t.due === today)
        const tomorrow = addDaysISO(today, 1)
        roll.forEach((t) => update(t.id, { due: tomorrow }))
        const doneToday = log.filter((e) => e.kind === 'done' && e.date === today).map((e) => e.title)
        try {
          const b = await postJSON<{ text: string; audio: string }>('/api/briefing', {
            kind: 'evening',
            done_today: doneToday,
            soon,
            moved: roll.length,
            lang,
          })
          playBase64(b.audio)
          flash(b.text)
          note(`Evening wrap-up: ${b.text}`)
        } catch {
          note('Evening wrap-up skipped: Pendy could not reach Sarvam.')
        }
        if (roll.length) note(`Moved ${roll.length} unfinished practice task${roll.length > 1 ? 's' : ''} to tomorrow.`)
      }
    }

    const first = window.setTimeout(() => void tick(), 6000)
    const every = window.setInterval(() => void tick(), 60000)
    return () => {
      clearTimeout(first)
      clearInterval(every)
    }
  }, [])
}
