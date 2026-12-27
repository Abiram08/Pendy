import { todayISO } from './api'

export interface AgentQuestion {
  id: string
  question: string
  hint: string
  options?: string[]
}

export type AgentEvent =
  | { type: 'thinking' }
  | { type: 'say'; text: string }
  | { type: 'ask'; id: string; questions: AgentQuestion[] }
  | { type: 'answered'; pairs: [string, string][] }
  | {
      type: 'document'
      kind: string
      title: string
      content: string
      check?: { ok: boolean; summary: string; issues: { what: string; in_draft: string; expected: string }[] }
    }
  | { type: 'message'; channel: 'whatsapp' | 'email' | 'sms'; to: string; subject: string; body: string }
  | { type: 'subtasks'; items: { title: string; due: string }[] }
  | { type: 'reminder'; when: string; note: string }
  | { type: 'calc'; expression: string; result: string }
  | { type: 'translation'; target: string; text: string }
  | { type: 'done'; summary: string; next_step: string; audio?: string | null }
  | { type: 'state'; messages: unknown[]; docs_checked: number }
  | { type: 'tool'; name: string }
  | { type: 'error'; message: string }

export interface AgentState {
  goal: string
  status: 'idle' | 'running' | 'asking' | 'done' | 'error'
  events: AgentEvent[]
  messages: unknown[]
  pendingId?: string
  questions?: AgentQuestion[]
  facts: Record<string, string>
  docsChecked: number
}

export function newAgent(goal: string): AgentState {
  return { goal, status: 'idle', events: [], messages: [], facts: {}, docsChecked: 0 }
}

/** POSTs to the agent and calls onEvent for each streamed NDJSON line. */
export async function streamAgent(body: object, onEvent: (e: AgentEvent) => void): Promise<void> {
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ today: todayISO(), ...body }),
  })
  if (!res.ok || !res.body) {
    let message = `Pendy couldn't start (${res.status}).`
    try {
      message = (await res.json()).detail ?? message
    } catch {
      /* keep default */
    }
    throw new Error(message)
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

export function messageLink(m: Extract<AgentEvent, { type: 'message' }>): string {
  const text = encodeURIComponent(m.body)
  const digits = m.to.replace(/\D/g, '')
  if (m.channel === 'email')
    return `mailto:${m.to.includes('@') ? m.to : ''}?subject=${encodeURIComponent(m.subject)}&body=${text}`
  if (m.channel === 'sms') return `sms:${digits.length >= 10 ? digits : ''}?body=${text}`
  const phone = digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : ''
  return `https://wa.me/${phone}?text=${text}`
}
