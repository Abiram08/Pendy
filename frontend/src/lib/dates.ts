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
  tags: string[]
}

/** Editor syntax: "- [ ] Pay fees @friday #college" */
export function parseLine(raw: string): ParsedLine {
  let due: string | undefined
  const tags: string[] = []
  const words = raw.replace(/^\s*-?\s*\[\s?\]\s*/, '').split(/\s+/)
  const kept = words.filter((w) => {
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
  return { title: kept.join(' ').trim(), due, tags }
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
