import { useCallback, useEffect, useRef, useState } from 'react'
import { speak } from './api'
import { newAgent, reduceRun, RunGone, streamAgent, type AgentEvent, type AgentState } from './agent'
import { company } from './apply'
import { eveningBefore } from './todo'
import { deviceId } from './remember'
import { newTask, type Task } from './store'
import { prepTasks } from './tasks'

/** What Pendy is doing right now, from the tool it just started. */
const WORKING: Record<string, string> = {
  make_plan: 'Making a plan…',
  write_document: 'Writing it up, then a second model checks it…',
  prepare_message: 'Writing it, then a second model checks it…',
  calculate: 'Doing the maths…',
  add_subtasks: 'Noting what is left for you…',
  prep_plan: 'Building your day-by-day prep plan…',
  set_reminder: 'Setting a reminder…',
  translate: 'Translating…',
}

interface Deps {
  tasks: Task[]
  lang: string
  profile: string
  update: (id: string, patch: Partial<Task>) => void
  add: (t: Task) => void
  remove: (id: string) => void
  note: (text: string) => void
  remember: (facts: Record<string, string>) => void
  /** The task on screen: only its run reads its summary aloud. */
  visible: string | null
}

const name = (t: Task) => (t.followUpOf ? t.title : company(t))

/**
 * The one place agent runs are followed. The work itself happens on the server, so a run carries on
 * when the page closes; each event is saved to its task, so everything on screen just renders task.agent.
 */
export function useAgents(deps: Deps) {
  const ref = useRef(deps)
  ref.current = deps
  const inflight = useRef(new Set<string>())
  /** Task id to what its agent is doing now. A task is working exactly while it has an entry. */
  const [working, setWorking] = useState<Record<string, string>>({})

  const label = (id: string, text?: string) =>
    setWorking((w) => {
      const next = { ...w }
      if (text === undefined) delete next[id]
      else next[id] = text
      return next
    })

  /** What an event changes outside the run itself: the draft, the prep plan, the reminder, the log. */
  const effects = (task: Task, e: AgentEvent) => {
    const { update, add, remove, note, tasks, visible } = ref.current
    if (e.type === 'document') update(task.id, { draft: { subject: e.title, body: e.content }, check: e.check })
    else if (e.type === 'message') update(task.id, { check: e.check })
    else if (e.type === 'prep') {
      tasks.filter((t) => t.parentId === task.id && !t.done).forEach((t) => remove(t.id))
      prepTasks(e.items, task, tasks).forEach(add)
      note(`${name(task)}: planned ${e.items.length} prep day${e.items.length === 1 ? '' : 's'}.`)
    } else if (e.type === 'subtasks')
      // The date has its own place on the row, so it doesn't need to be in the name too.
      e.items.forEach((i) =>
        add(newTask({ title: i.title.replace(/\s*(\b(on|by)\s+)?\(?\d{4}-\d{2}-\d{2}\)?|\s+(on|by)\s+\d{1,2}(st|nd|rd|th)?\s+[a-z]{3,9}(\s+\d{4})?$/gi, '').trim() || i.title, due: i.due || undefined, remindAt: eveningBefore(i.due), who: 'you', lang: task.lang })),
      )
    else if (e.type === 'reminder') {
      update(task.id, { remindAt: e.when, reminded: undefined })
      note(`${name(task)}: set a spoken reminder for ${e.when.replace('T', ' ')}.`)
    } else if (e.type === 'ask') note(`${name(task)}: Pendy needs ${e.questions.length} answer${e.questions.length === 1 ? '' : 's'} from you.`)
    else if (e.type === 'done') {
      update(task.id, { readyAt: Date.now() })
      note(`${name(task)}: everything Pendy can do is ready. Your turn.`)
      if (visible === task.id) speak(`${e.summary} ${e.next_step}`, task.lang ?? ref.current.lang).catch(() => {})
    } else if (e.type === 'error') note(`${name(task)}: Pendy stopped (${e.message}).`)
  }

  /** Listens to a run until it ends. A dropped connection picks up where it left off, so nothing is lost or done twice. */
  const listen = useCallback(async (task: Task, start: AgentState, from: object) => {
    if (inflight.current.has(task.id)) return
    inflight.current.add(task.id)
    let run = start
    ref.current.update(task.id, { agent: run })
    label(task.id, 'Thinking…')
    const onEvent = (e: AgentEvent) => {
      if (e.type === 'thinking') label(task.id, 'Thinking…')
      else if (e.type === 'tool') label(task.id, WORKING[e.name] ?? 'Working…')
      else if (e.type !== 'run') effects(task, e)
      run = reduceRun(run, e)
      ref.current.update(task.id, { agent: run })
    }
    for (let tries = 0; run.status === 'running'; tries++) {
      try {
        await streamAgent(tries === 0 ? from : { runId: run.runId, after: run.seen ?? 0 }, onEvent)
        if (run.status === 'running') throw new Error('The connection dropped.')
      } catch (err) {
        if (run.status !== 'running') break
        if (run.runId && !(err instanceof RunGone) && tries < 4) {
          label(task.id, 'Reconnecting…')
          await new Promise((r) => setTimeout(r, 1500 * (tries + 1)))
          continue
        }
        onEvent({ type: 'error', message: err instanceof Error ? err.message : String(err) })
      }
    }
    inflight.current.delete(task.id)
    label(task.id)
  }, [])

  const go = useCallback(
    (task: Task, start: AgentState, answers: Record<string, string> = {}) => {
      const { lang, profile } = ref.current
      const run: AgentState = { ...start, status: 'running', pendingId: undefined, questions: undefined, runId: undefined, seen: 0 }
      return listen(task, run, {
        goal: run.goal,
        context: [task.notes && `Notes from the person: ${task.notes}`, task.source?.summary, task.source?.text].filter(Boolean).join('\n\n'),
        profile,
        due: task.due ?? '',
        lang: task.lang ?? lang,
        messages: run.messages,
        facts: run.facts,
        docs_checked: run.docsChecked,
        answers,
        device: deviceId(),
        task: task.id,
        title: task.title,
      })
    },
    [listen],
  )

  // The page was closed mid-run: catch up on what Pendy did meanwhile.
  useEffect(() => {
    for (const t of ref.current.tasks)
      if (t.agent?.status === 'running' && t.agent.runId) void listen(t, t.agent, { runId: t.agent.runId, after: t.agent.seen ?? 0 })
  }, [listen])

  /** Starts a task's run, or picks up a stopped one where it left off. */
  const start = useCallback(
    (task: Task) => {
      const saved = task.agent
      void go(task, saved && saved.messages.length && saved.status !== 'done' ? saved : newAgent(task.agentGoal ?? task.title))
    },
    [go],
  )

  /** Sends the person's answers to the agent's questions and carries on. */
  const answer = useCallback(
    (task: Task, answers: Record<string, string>) => {
      const run = task.agent
      if (!run?.pendingId) return
      const filled = Object.fromEntries(Object.entries(answers).filter(([, v]) => v.trim()))
      const pairs: [string, string][] = (run.questions ?? []).map((q) => [q.question, filled[q.id] ?? '(skipped)'])
      if (Object.keys(filled).length) ref.current.remember(filled)
      void go(task, { ...run, facts: { ...run.facts, ...filled }, events: [...run.events, { type: 'answered', pairs }] }, filled)
    },
    [go],
  )

  /** Throws the run and its unfinished prep away and starts again. */
  const redo = useCallback(
    (task: Task) => {
      ref.current.tasks.filter((t) => t.parentId === task.id && !t.done).forEach((t) => ref.current.remove(t.id))
      void go(task, newAgent(task.agentGoal ?? task.title))
    },
    [go],
  )

  return { working, start, answer, redo }
}
