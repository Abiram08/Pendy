import { useCallback, useEffect, useState } from 'react'
import type { AgentState } from './agent'

export interface Source {
  name: string
  text: string
  summary: string
  issuer: string
  requiredDetails: { label: string; why: string }[]
  documents: string[]
  keyDates: { label: string; date: string }[]
  amounts: string[]
}

export interface Question {
  id: string
  question: string
  hint: string
}

export interface JobInfo {
  company: string
  role: string
  due_text: string
  eligibility: { rule: string; status: 'meets' | 'does_not_meet' | 'unknown'; evidence: string }[]
  required_skills: string[]
  missing_skills: string[]
  how_to_apply: string
  apply_to: string
  asks_for: string[]
  /** The selection process as the post lists it. Older tasks may not have it. */
  rounds?: string[]
  key_dates?: { label: string; date: string }[]
}

export type Repeat = 'day' | 'weekday' | 'week' | 'month'

export type TaskKind = 'application' | 'coding' | 'concept' | 'mock' | 'other'

export interface Task {
  /** Whether Pendy can do it by itself, or only the person can. */
  who?: 'pendy' | 'you'
  /** The language the person said it in. Pendy answers in it. */
  lang?: string
  id: string
  title: string
  due?: string
  tags: string[]
  done: boolean
  createdAt: number
  laterCount: number
  notes?: string
  /** Pinned to the top. */
  star?: boolean
  /** Ticking it off brings it back on the next date. */
  repeat?: Repeat
  checklist?: { id: string; text: string; done: boolean }[]
  /** What the person gives themselves when it's done. */
  reward?: string
  /** Local datetime "YYYY-MM-DDTHH:MM" for a spoken reminder. */
  remindAt?: string
  /** The remindAt value that has already fired. */
  reminded?: string
  source?: Source
  firstStep?: string
  steps?: { step: string; why: string; next_steps: string[] }
  questions?: Question[]
  answers?: Record<string, string>
  draft?: { subject: string; body: string }
  check?: { ok: boolean; summary: string; issues: { what: string; in_draft: string; expected: string }[] }
  plan?: { plan: string; first_action: string; when: string }
  agent?: AgentState
  /** What the agent is asked to do, when it differs from the title. */
  agentGoal?: string
  kind?: TaskKind
  job?: JobInfo
  /** Coding problem link the student opens and marks done. */
  link?: string
  concept?: { title: string; topic: string }
  /** When Pendy finished preparing it, so a ready-but-unsent application can be noticed. */
  readyAt?: number
  /** When it was ticked off. */
  doneAt?: number
  /** When the person said they sent it. */
  sentAt?: number
  /** The job this prep item belongs to, so a redo can clear them. */
  parentId?: string
  /** The application this follow-up belongs to. */
  followUpOf?: string
}

const KEY = 'pendy.tasks.v1'

function load(): Task[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Task[]
  } catch {
    return []
  }
}

export function newTask(partial: Partial<Task> & { title: string }): Task {
  return {
    id: crypto.randomUUID(),
    tags: [],
    done: false,
    createdAt: Date.now(),
    laterCount: 0,
    ...partial,
  }
}

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>(load)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(tasks))
    } catch {
      // Out of room: the agent's working notes on finished tasks are the big part, and nothing needs them again.
      const light = tasks.map((t) => (t.done && t.agent ? { ...t, agent: { ...t.agent, messages: [] }, source: undefined } : t))
      try {
        localStorage.setItem(KEY, JSON.stringify(light))
      } catch {
        /* still full: this visit keeps working from memory */
      }
    }
  }, [tasks])

  const add = useCallback((t: Task) => setTasks((all) => [t, ...all]), [])
  const update = useCallback(
    (id: string, patch: Partial<Task> | ((t: Task) => Partial<Task>)) =>
      setTasks((all) => all.map((t) => (t.id === id ? { ...t, ...(typeof patch === 'function' ? patch(t) : patch) } : t))),
    [],
  )
  const remove = useCallback((id: string) => setTasks((all) => all.filter((t) => t.id !== id)), [])

  return { tasks, add, update, remove }
}

export function usePref<T extends string>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (localStorage.getItem(`pendy.${key}`) as T) ?? initial)
  useEffect(() => {
    localStorage.setItem(`pendy.${key}`, value)
  }, [key, value])
  return [value, setValue] as const
}
