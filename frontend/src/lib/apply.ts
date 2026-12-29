import type { AgentEvent } from './agent'
import type { Task } from './store'

export type Outgoing = Extract<AgentEvent, { type: 'message' }>

/** The message the agent prepared for this task, if any: the last one wins. */
export function outgoing(task: Task): Outgoing | undefined {
  const events = task.agent?.events ?? []
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.type === 'message') return e
  }
  return undefined
}

/** A link from the post to apply on, when it gives one instead of an email. */
export function applyLink(task: Task): string {
  const to = task.job?.apply_to ?? ''
  return /^https?:\/\//.test(to) ? to : ''
}

/** Placeholders the draft left for facts only the student has, like [your GitHub link]. */
export function blanks(...texts: (string | undefined)[]): string[] {
  const found = new Set<string>()
  for (const t of texts) for (const m of (t ?? '').matchAll(/\[[^\]\n]{2,60}\]/g)) found.add(m[0])
  return [...found]
}

export function fill(text: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((s, [k, v]) => (v.trim() ? s.split(k).join(v.trim()) : s), text)
}

/** Ready to send: Pendy finished, it isn't sent, and there is something to send. */
export function readyToSend(t: Task): boolean {
  return !t.done && !t.sentAt && t.agent?.status === 'done' && (!!outgoing(t) || !!t.draft)
}

/** How to name a ready task in a sentence: "your Acme application" or the task title. */
export function whatReady(t: Task): string {
  return t.kind === 'application' ? `your ${company(t)} application` : `"${t.title}"`
}

/** Posts often shout the company name; "NIMBUS LEDGER" reads better as "Nimbus Ledger". Short ones like "TCS" stay. */
export function unshout(name: string): string {
  return name === name.toUpperCase() && /[A-Z]{4}/.test(name) ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : name
}

export function company(t: Task): string {
  if (t.kind !== 'application') return t.title
  const name = t.job?.company || t.title.replace(/^(apply|application)( to| for)?:?\s*/i, '')
  return unshout(name)
}
