import { newAgent, streamAgent, type AgentEvent, type AgentState } from './agent'
import type { Task } from './store'

/** What an agent event changes outside the run itself: the task's draft, new tasks, the finished time. */
export interface Effects {
  onUpdate: (patch: Partial<Task>) => void
  onAddTasks: (items: Partial<Task>[]) => void
  onFinished: (summary: string) => void
}

export function agentContext(task: Task): string {
  return task.source ? `${task.source.summary}\n\n${task.source.text}` : ''
}

export function applyEffects(e: AgentEvent, task: Task, fx: Effects) {
  if (e.type === 'document') fx.onUpdate({ draft: { subject: e.title, body: e.content }, check: e.check })
  else if (e.type === 'subtasks') fx.onAddTasks(e.items.map((i) => ({ title: i.title, due: i.due || undefined, tags: ['pendy'] })))
  else if (e.type === 'reminder') fx.onAddTasks([{ title: e.note || task.title, due: e.when.slice(0, 10), remindAt: e.when, tags: ['reminder'] }])
  else if (e.type === 'done') fx.onFinished(e.summary)
}

/** Folds one event into the run, the same way the agent window does. */
export function reduceRun(r: AgentState, e: AgentEvent): AgentState {
  switch (e.type) {
    case 'thinking':
    case 'tool':
      return r
    case 'state':
      return { ...r, messages: e.messages, docsChecked: e.docs_checked }
    case 'ask':
      return { ...r, status: 'asking', pendingId: e.id, questions: e.questions, events: [...r.events, e] }
    case 'done':
      return { ...r, status: 'done', events: [...r.events, { ...e, audio: undefined }] }
    case 'error':
      return { ...r, status: 'error', events: [...r.events, e] }
    default:
      return { ...r, events: [...r.events, e] }
  }
}

/**
 * Runs the agent on a task with no window open, until it finishes or needs the person.
 * The run is saved to the task after every event, so opening it later shows the whole story.
 */
export async function runInBackground(task: Task, lang: string, profile: string, fx: Effects): Promise<AgentState> {
  let run: AgentState = { ...newAgent(task.agentGoal ?? task.title), status: 'running' }
  fx.onUpdate({ agent: run })
  try {
    await streamAgent(
      { goal: run.goal, context: agentContext(task), profile, due: task.due ?? '', lang, messages: [], facts: {}, docs_checked: 0 },
      (e) => {
        applyEffects(e, task, fx)
        const next = reduceRun(run, e)
        if (next !== run) {
          run = next
          fx.onUpdate({ agent: run })
        }
      },
    )
  } catch (err) {
    run = reduceRun(run, { type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
  if (run.status === 'running') run = { ...run, status: 'done' }
  fx.onUpdate({ agent: run })
  return run
}
