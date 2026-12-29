import { todayISO } from './api'
import { daysUntil } from './dates'
import { newTask, type Repeat, type Task } from './store'

export const REPEATS: [Repeat, string][] = [
  ['day', 'Every day'],
  ['weekday', 'Every weekday'],
  ['week', 'Every week'],
  ['month', 'Every month'],
]
export const repeatLabel = (r?: Repeat) => REPEATS.find(([k]) => k === r)?.[1] ?? ''

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + days)
  return todayISO(d)
}

/** The usual nudge: seven in the evening, the day before. Nothing when that has passed. */
export function eveningBefore(due?: string): string | undefined {
  if (!due) return undefined
  const at = `${shift(due, -1)}T19:00`
  return new Date(at).getTime() > Date.now() ? at : undefined
}

/** The next date after today that fits the rhythm, counted from the last due date. */
export function nextDate(from: string, repeat: Repeat, today = todayISO()): string {
  const [, , day] = from.split('-').map(Number)
  let at = from
  let months = 0
  do {
    if (repeat === 'month') {
      // Counted from the first date every time, so the 31st comes back after a short month.
      months += 1
      const d = new Date(`${from.slice(0, 7)}-01T00:00:00`)
      d.setMonth(d.getMonth() + months)
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
      d.setDate(Math.min(day, last))
      at = todayISO(d)
    } else {
      at = shift(at, repeat === 'week' ? 7 : 1)
      while (repeat === 'weekday' && [0, 6].includes(new Date(`${at}T00:00:00`).getDay())) at = shift(at, 1)
    }
  } while (at <= today)
  return at
}

/** What comes back when a repeating task is ticked off: a clean copy, with the reminder moved along with the date. */
export function nextTurn(t: Task): Task | null {
  if (!t.repeat) return null
  const from = t.due ?? todayISO()
  const due = nextDate(from, t.repeat)
  let remindAt: string | undefined
  if (t.remindAt) {
    const gap = Math.round((new Date(`${t.remindAt.slice(0, 10)}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000)
    remindAt = `${shift(due, Math.min(gap, 0))}${t.remindAt.slice(10)}`
    if (new Date(remindAt).getTime() <= Date.now()) remindAt = `${due}${t.remindAt.slice(10)}`
  }
  return newTask({
    title: t.title,
    who: t.who,
    lang: t.lang,
    tags: t.tags,
    notes: t.notes,
    star: t.star,
    repeat: t.repeat,
    agentGoal: t.agentGoal,
    firstStep: t.firstStep,
    checklist: t.checklist?.map((c) => ({ ...c, done: false })),
    due,
    remindAt,
  })
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Adds lines as they are, without AI. A plain English day in the line becomes its date. */
export function plainTasks(text: string): Task[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 1)
    .slice(0, 30)
    .map((line) => {
      const said = line.toLowerCase()
      const day = DAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(said))
      const due = /\b(next|after)\b/.test(said)
        ? undefined
        : /\b(today|tonight)\b/.test(said)
          ? todayISO()
          : /\btomorrow\b/.test(said)
            ? shift(todayISO(), 1)
            : day >= 0
              ? shift(todayISO(), (day - new Date().getDay() + 7) % 7 || 7)
              : undefined
      return newTask({ title: line.slice(0, 200), who: 'you', due })
    })
}

export type View = 'all' | 'today' | 'week' | 'done'

/** Late things and starred ones count as today's, because that is when they need doing. */
export function inView(t: Task, view: View): boolean {
  if (view === 'done') return t.done
  if (t.done) return false
  if (view === 'all') return true
  const d = daysUntil(t.due)
  if (t.star || t.agent?.status === 'asking') return true
  return d !== null && d <= (view === 'today' ? 0 : 6)
}

export function matches(t: Task, find: string): boolean {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const all = [t.title, t.notes, ...t.tags, ...(t.checklist ?? []).map((c) => c.text)].join(' ').toLowerCase()
  return words.every((w) => all.includes(w))
}

/** The whole list as a file, since it lives only in this browser. */
export function saveCopy(tasks: Task[]) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ pendy: 1, tasks })], { type: 'application/json' }))
  a.download = `pendy-${todayISO()}.json`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export async function readCopy(file: File): Promise<Task[]> {
  let saved: { pendy?: number; tasks?: Task[] }
  try {
    saved = JSON.parse(await file.text()) as typeof saved
  } catch {
    throw new Error("That file isn't a Pendy list.")
  }
  if (saved?.pendy !== 1 || !Array.isArray(saved.tasks)) throw new Error("That file isn't a Pendy list.")
  return saved.tasks
    .filter((t) => typeof t?.id === 'string' && typeof t.title === 'string')
    .map((t) => ({
      ...newTask({ title: t.title }),
      ...t,
      tags: Array.isArray(t.tags) ? t.tags : [],
      // A file can come from anyone, so only plain web links survive.
      link: /^https:\/\//.test(t.link ?? '') ? t.link : undefined,
    }))
}
