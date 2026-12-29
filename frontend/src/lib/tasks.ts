import type { PrepItem } from './agent'
import { readyToSend } from './apply'
import { pickProblem, problemLink } from './problems'
import { newTask, type Task } from './store'

export type Status = 'new' | 'working' | 'asking' | 'ready' | 'yours' | 'stopped' | 'done'

/** Where a task stands. It is working exactly while a run is open for it. */
export function statusOf(t: Task, working: boolean): Status {
  if (t.done) return 'done'
  if (working) return 'working'
  switch (t.agent?.status) {
    case 'asking':
      return 'asking'
    case 'done':
      return readyToSend(t) ? 'ready' : 'yours'
    case 'error':
    case 'running':
      return 'stopped'
    default:
      return 'new'
  }
}

/** Tasks Pendy can do by itself. Ones saved before this was recorded count when they were made for the agent. */
export const isPendys = (t: Task) => (t.who ? t.who === 'pendy' : t.kind === 'application' || !!t.agentGoal)

export type Lane = 'attention' | 'working' | 'pendy' | 'you' | 'done'

export function laneOf(t: Task, status: Status): Lane {
  if (status === 'done') return 'done'
  if (status === 'working') return 'working'
  if (status !== 'new') return 'attention'
  return isPendys(t) ? 'pendy' : 'you'
}

/** Important first, then the nearest deadline, then the ones put off most often. */
export function byUrgency(a: Task, b: Task): number {
  return Number(!!b.star) - Number(!!a.star) || (a.due || '9999').localeCompare(b.due || '9999') || b.laterCount - a.laterCount || a.createdAt - b.createdAt
}

/** Turns the agent's prep plan into tasks under the job. Coding days link to a real practice problem. */
export function prepTasks(items: PrepItem[], job: Task, tasks: Task[]): Task[] {
  const solved = new Set(tasks.filter((t) => t.kind === 'coding' && t.link).map((t) => t.link!))
  return items.map((i) => {
    const base = { due: i.date, parentId: job.id, tags: ['prep'], who: 'you' as const }
    if (i.kind === 'coding') {
      const p = pickProblem([i.topic], solved)
      solved.add(problemLink(p))
      return newTask({ ...base, title: `Solve: ${p.title}`, kind: 'coding', link: problemLink(p), concept: { title: p.title, topic: p.topic } })
    }
    if (i.kind === 'concept') return newTask({ ...base, title: i.title, kind: 'concept', concept: { title: i.title, topic: i.topic } })
    if (i.kind === 'mock') return newTask({ ...base, title: i.title, kind: 'mock' })
    return newTask({ ...base, title: i.title, kind: 'other' })
  })
}
