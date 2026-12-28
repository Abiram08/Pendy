import { useCallback, useEffect, useRef, useState } from 'react'
import { postJSON } from './api'
import { readyToSend } from './apply'
import type { Task } from './store'
import { isPendys } from './tasks'

/** A random name for this browser. The server knows a person only by this, and only once they switch reminders on. */
export function deviceId(): string {
  let id = localStorage.getItem('pendy.device')
  if (!id) localStorage.setItem('pendy.device', (id = crypto.randomUUID()))
  return id
}

export const toEpoch = (local: string) => new Date(local).getTime() / 1000

export function toLocal(epoch: number): string {
  const d = new Date(epoch * 1000)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

interface Item {
  id: string
  title: string
  step: string
  state: 'you' | 'pendy' | 'ready'
  at: number | null
  lang: string
}
type Change = { id: string; done?: boolean; at?: number }
type Synced = Record<string, string>

const SYNCED = 'pendy.synced'
const ON = 'pendy.remember'

const readSynced = (): Synced => JSON.parse(localStorage.getItem(SYNCED) ?? '{}') as Synced

/** What the server should be told: new or moved reminders, and ones to forget. Past ones are left alone, so nothing fires twice. */
export function pending(tasks: Task[], lang: string, synced: Synced, now = Date.now() / 1000): Item[] {
  const out: Item[] = []
  const open = new Set<string>()
  for (const t of tasks) {
    if (t.done || !t.remindAt) continue
    open.add(t.id)
    const at = toEpoch(t.remindAt)
    if (at <= now) continue
    const item: Item = {
      id: t.id,
      title: t.title,
      step: t.firstStep ?? '',
      state: readyToSend(t) ? 'ready' : isPendys(t) && !t.agent ? 'pendy' : 'you',
      at,
      lang: t.lang ?? lang,
    }
    if (synced[t.id] !== JSON.stringify(item)) out.push(item)
  }
  for (const id of Object.keys(synced)) if (!open.has(id)) out.push({ id, title: '', step: '', state: 'you', at: null, lang })
  return out.slice(0, 60)
}

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const raw = atob(b64.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

async function subscribe(key: string): Promise<PushSubscription> {
  const reg = await navigator.serviceWorker.ready
  const existing = await reg.pushManager.getSubscription()
  if (existing) {
    const used = new Uint8Array(existing.options.applicationServerKey ?? new ArrayBuffer(0))
    if (used.join() === keyBytes(key).join()) return existing
    await existing.unsubscribe()
  }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
}

export type PushState = 'off' | 'on' | 'blocked' | 'unsupported'

interface Deps {
  tasks: Task[]
  lang: string
  pushKey: string
  update: (id: string, patch: Partial<Task>) => void
}

/** Keeps the server's reminders in step with the list, so Pendy can nudge the person after the tab is closed. */
export function useRemember({ tasks, lang, pushKey, update }: Deps) {
  const [saved, setSaved] = useState<{ push: boolean; email: string }>(() => {
    try {
      return { push: false, email: '', ...(JSON.parse(localStorage.getItem(ON) ?? '{}') as object) }
    } catch {
      return { push: false, email: '' }
    }
  })
  const save = useCallback((next: { push: boolean; email: string }) => {
    localStorage.setItem(ON, JSON.stringify(next))
    setSaved(next)
  }, [])

  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  const push: PushState = !supported ? 'unsupported' : Notification.permission === 'denied' ? 'blocked' : saved.push ? 'on' : 'off'
  const active = saved.push || !!saved.email

  const ref = useRef({ tasks, lang, update, active, saved })
  ref.current = { tasks, lang, update, active, saved }

  const sync = useCallback(async () => {
    const { tasks, lang, update, active, saved } = ref.current
    if (!active) return
    const send = (items: Item[]) => postJSON<{ changes: Change[]; new: boolean; email: string }>('/api/remember', { device: deviceId(), lang, items })
    let synced = readSynced()
    let items = pending(tasks, lang, synced)
    const { changes, new: forgotten, email } = await send(items)
    if (forgotten && Object.keys(synced).length) {
      synced = {}
      items = pending(tasks, lang, synced)
      await send(items)
    }
    if (saved.email !== email) save({ ...saved, email })
    for (const i of items) {
      if (i.at === null) delete synced[i.id]
      else synced[i.id] = JSON.stringify(i)
    }
    localStorage.setItem(SYNCED, JSON.stringify(synced))
    for (const c of changes) {
      if (c.done) update(c.id, { done: true, doneAt: Date.now() })
      else if (c.at) update(c.id, { remindAt: toLocal(c.at), reminded: undefined })
    }
  }, [save])

  // The list changed: tell the server, once things settle.
  useEffect(() => {
    if (!active) return
    const t = window.setTimeout(() => void sync().catch(() => {}), 1200)
    return () => clearTimeout(t)
  }, [tasks, lang, active, sync])

  // Coming back to the tab: pick up what was tapped on notifications meanwhile.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible') void sync().catch(() => {})
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [sync])

  useEffect(() => {
    if (supported) void navigator.serviceWorker.register('/sw.js').catch(() => {})
  }, [supported])

  // Browsers renew push addresses now and then, so refresh ours on every visit.
  useEffect(() => {
    if (!saved.push || !pushKey || !supported) return
    void subscribe(pushKey)
      .then((s) => postJSON('/api/remember/push', { device: deviceId(), lang: ref.current.lang, subscription: s.toJSON() }))
      .catch(() => {})
  }, [saved.push, pushKey, supported])

  const enablePush = useCallback(async () => {
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in your browser settings.')
    const s = await subscribe(pushKey)
    await postJSON('/api/remember/push', { device: deviceId(), lang: ref.current.lang, subscription: s.toJSON() })
    save({ ...saved, push: true })
    await postJSON('/api/remember/test', { device: deviceId() })
  }, [pushKey, save, saved])

  const requestEmail = (email: string) => postJSON('/api/remember/email', { device: deviceId(), lang: ref.current.lang, email })
  const confirmEmail = async (code: string) => {
    const r = await postJSON<{ email: string }>('/api/remember/email/confirm', { device: deviceId(), lang: ref.current.lang, code })
    save({ ...saved, email: r.email })
  }

  const off = async () => {
    await postJSON('/api/remember/off', { device: deviceId() })
    if (supported) await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe()
    localStorage.removeItem(SYNCED)
    save({ push: false, email: '' })
  }

  return { active, push, email: saved.email, enablePush, requestEmail, confirmEmail, off }
}

export type Remember = ReturnType<typeof useRemember>
