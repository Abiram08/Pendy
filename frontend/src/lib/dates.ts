import { todayISO } from './api'

function addDays(base: Date, n: number): Date {
  const d = new Date(base)
  d.setDate(d.getDate() + n)
  return d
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
