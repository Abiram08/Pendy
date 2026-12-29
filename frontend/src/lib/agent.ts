import { inviteHeader, todayISO } from './api'

export interface AgentQuestion {
  id: string
  question: string
  hint: string
  options?: string[]
}

/** What the second model said about a draft. */
export interface DraftCheck {
  ok: boolean
  summary: string
  issues: { what: string; in_draft: string; expected: string }[]
}

export type AgentEvent =
  | { type: 'thinking' }
  | { type: 'say'; text: string }
  | { type: 'plan'; steps: PlanStep[] }
  | { type: 'ask'; id: string; questions: AgentQuestion[] }
  | { type: 'answered'; pairs: [string, string][] }
  | {
      type: 'document'
      kind: string
      title: string
      content: string
      check?: DraftCheck
    }
  | { type: 'message'; channel: 'whatsapp' | 'email' | 'sms'; to: string; subject: string; body: string; check?: DraftCheck }
  | { type: 'calc'; expression: string; result: string }
  | { type: 'subtasks'; items: { title: string; due: string }[] }
  | { type: 'prep'; items: PrepItem[] }
  | { type: 'reminder'; when: string; note: string }
  | { type: 'translation'; target: string; text: string }
  | { type: 'done'; summary: string; next_step: string }
  | { type: 'state'; messages: unknown[]; docs_checked: number }
  | { type: 'run'; id: string }
  | { type: 'tool'; name: string }
  | { type: 'error'; message: string }

/** One day of a job's prep plan, as the agent wrote it. */
export interface PrepItem {
  date: string
  title: string
  kind: 'coding' | 'concept' | 'mock' | 'task'
  topic: string
}

export interface PlanStep {
  step: string
  /** The tool that does the step, or 'you' for what only the person can do. */
  by: string
}

/** Which plan tool each kind of event shows was used. */
const EVENT_TOOL: Partial<Record<AgentEvent['type'], string>> = {
  ask: 'ask_user',
  document: 'write_document',
  message: 'prepare_message',
  calc: 'calculate',
  subtasks: 'add_subtasks',
  prep: 'prep_plan',
  reminder: 'set_reminder',
  translation: 'translate',
}

/** The latest plan, each step marked done once the agent has really used its tool. */
export function planProgress(events: AgentEvent[]): { step: string; by: string; done: boolean }[] {
  const at = events.findLastIndex((e) => e.type === 'plan')
  if (at < 0) return []
  const plan = events[at] as Extract<AgentEvent, { type: 'plan' }>
  const used: Record<string, number> = {}
  for (const e of events.slice(at + 1)) {
    const tool = EVENT_TOOL[e.type]
    if (tool) used[tool] = (used[tool] ?? 0) + 1
  }
  return plan.steps.map((s) => {
    const done = s.by !== 'you' && (used[s.by] ?? 0) > 0
    if (done) used[s.by]--
    return { ...s, done }
  })
}

export interface AgentState {
  goal: string
  status: 'idle' | 'running' | 'asking' | 'done' | 'error'
  events: AgentEvent[]
  messages: unknown[]
  pendingId?: string
  questions?: AgentQuestion[]
  facts: Record<string, string>
  docsChecked: number
  /** The server's run, and how many of its events are already in here, so a reopened page can catch up. */
  runId?: string
  seen?: number
}

export function newAgent(goal: string): AgentState {
  return { goal, status: 'idle', events: [], messages: [], facts: {}, docsChecked: 0 }
}

/** Folds one streamed event into the run. */
export function reduceRun(r: AgentState, e: AgentEvent): AgentState {
  if (e.type === 'run') return { ...r, runId: e.id, seen: 0 }
  r = { ...r, seen: (r.seen ?? 0) + 1 }
  switch (e.type) {
    case 'thinking':
    case 'tool':
      return r
    case 'state':
      return { ...r, messages: e.messages, docsChecked: e.docs_checked }
    case 'ask':
      return { ...r, status: 'asking', pendingId: e.id, questions: e.questions, events: [...r.events, e] }
    case 'done':
      return { ...r, status: 'done', events: [...r.events, e] }
    case 'error':
      return { ...r, status: 'error', events: [...r.events, e] }
    default:
      return { ...r, events: [...r.events, e] }
  }
}

/** Thrown when the server no longer knows a run, so trying again is pointless. */
export class RunGone extends Error {}

/** Starts a run (a body), or picks one up from where this page stopped listening (an id). Calls onEvent for each line. */
export async function streamAgent(from: object | { runId: string; after: number }, onEvent: (e: AgentEvent) => void): Promise<void> {
  const res = await ('runId' in from
    ? fetch(`/api/agent/${from.runId}?after=${(from as { after: number }).after}`)
    : fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...inviteHeader },
        body: JSON.stringify({ today: todayISO(), ...from }),
      }))
  if (!res.ok || !res.body) {
    let message = `Pendy couldn't start (${res.status}).`
    try {
      message = (await res.json()).detail ?? message
    } catch {
      /* keep default */
    }
    throw res.status >= 400 && res.status < 500 ? new RunGone(message) : new Error(message)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl: number
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (line) onEvent(JSON.parse(line) as AgentEvent)
    }
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as AgentEvent)
}

/** Many laptops have no mail app set up, so a plain email link does nothing there. Gmail in the browser always opens. */
export function gmailLink(m: Extract<AgentEvent, { type: 'message' }>): string {
  const q = new URLSearchParams({ view: 'cm', fs: '1', to: m.to.includes('@') ? m.to : '', su: m.subject, body: m.body })
  return `https://mail.google.com/mail/?${q}`
}

export function messageLink(m: Extract<AgentEvent, { type: 'message' }>): string {
  const text = encodeURIComponent(m.body)
  const digits = m.to.replace(/\D/g, '')
  if (m.channel === 'email')
    return `mailto:${m.to.includes('@') ? m.to : ''}?subject=${encodeURIComponent(m.subject)}&body=${text}`
  if (m.channel === 'sms') return `sms:${digits.length >= 10 ? digits : ''}?body=${text}`
  const phone = digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : ''
  return `https://wa.me/${phone}?text=${text}`
}
