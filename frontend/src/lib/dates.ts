import { todayISO } from './api'

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function addDays(base: Date, n: number): Date {
  const d = new Date(base)
  d.setDate(d.getDate() + n)
  return d
}

/** Turns "@friday", "@tomorrow", "@jan5", "@5jan", "@2027-01-05" into YYYY-MM-DD. */
export function parseDateWord(word: string, now = new Date()): string | null {
  const w = word.toLowerCase().replace(/^@/, '')
  if (w === 'today') return todayISO(now)
  if (w === 'tomorrow' || w === 'tmrw') return todayISO(addDays(now, 1))
  if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return w
  const day = DAYS.findIndex((d) => w.startsWith(d))
  if (day >= 0 && w.length >= 3) {
    const diff = (day - now.getDay() + 7) % 7 || 7
    return todayISO(addDays(now, diff))
  }
  const m = w.match(/^([a-z]{3})[a-z]*(\d{1,2})$/) ?? w.match(/^(\d{1,2})([a-z]{3})[a-z]*$/)
  if (m) {
    const [mon, dd] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]]
    const month = MONTHS.indexOf(mon)
    if (month >= 0) {
      let d = new Date(now.getFullYear(), month, Number(dd))
      if (todayISO(d) < todayISO(now)) d = new Date(now.getFullYear() + 1, month, Number(dd))
      return todayISO(d)
    }
  }
  return null
}

export interface ParsedLine {
  title: string
  due?: string
  remindAt?: string
  tags: string[]
}

/** "5pm", "5:30pm", "17:00" -> "17:00" */
export function parseTime(word: string): string | null {
  const m = word.toLowerCase().replace(/^@/, '').match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/)
  if (!m || (!m[2] && !m[3])) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

/** Editor syntax: "- [ ] Pay fees @friday 5pm #college" */
export function parseLine(raw: string): ParsedLine {
  let due: string | undefined
  let time: string | undefined
  const tags: string[] = []
  const words = raw.replace(/^\s*-?\s*\[\s?\]\s*/, '').split(/\s+/)
  const kept = words.filter((w) => {
    const t = parseTime(w)
    if (t && (w.startsWith('@') || /[ap]m$/i.test(w))) {
      time = t
      return false
    }
    if (w.startsWith('@') && w.length > 1) {
      const d = parseDateWord(w)
      if (d) {
        due = d
        return false
      }
    }
    if (w.startsWith('#') && w.length > 1) {
      tags.push(w.slice(1).toLowerCase())
      return false
    }
    return true
  })
  let remindAt: string | undefined
  if (time) {
    let day = due ?? todayISO()
    if (!due && `${day}T${time}` < `${todayISO()}T${new Date().toTimeString().slice(0, 5)}`) day = todayISO(addDays(new Date(), 1))
    remindAt = `${day}T${time}`
  }
  return { title: kept.join(' ').trim(), due, remindAt, tags }
}

export function friendlyDate(iso?: string): string {
  if (!iso) return ''
  const today = todayISO()
  if (iso === today) return 'Today'
  if (iso === todayISO(addDays(new Date(), 1))) return 'Tomorrow'
  const d = new Date(`${iso}T00:00:00`)
  const days = Math.round((d.getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000)
  const label = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  if (days < 0) return `${label} · overdue`
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${label}`
  return label
}

export function daysUntil(iso?: string): number | null {
  if (!iso) return null
  return Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(`${todayISO()}T00:00:00`).getTime()) / 86400000)
}

export function friendlyDateTime(local?: string): string {
  if (!local) return ''
  const [d, t] = local.split('T')
  const time = new Date(`${d}T${t}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${friendlyDate(d).replace(' · overdue', '')} ${time}`
}

/** Finds a plain spoken date ("friday", "tomorrow", "jan 5" is left to the model) in free text. */
export function spokenDate(text: string, now = new Date()): string | null {
  for (const raw of text.toLowerCase().split(/[^a-z]+/)) {
    if (/^(today|tomorrow|(sun|mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?)day)$/.test(raw)) return parseDateWord(raw, now)
  }
  return null
}
