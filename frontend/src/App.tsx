import { BellIcon, BellRingIcon, ChevronDownIcon, SparklesIcon, UserIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Capture, type Captured } from './components/Capture'
import { ConceptDialog } from './components/ConceptDialog'
import { JobDialog } from './components/JobDialog'
import { LaterModal } from './components/LaterModal'
import { Mascot } from './components/Mascot'
import { MockDialog } from './components/MockDialog'
import { ProfileDialog } from './components/ProfileDialog'
import { RemindDialog } from './components/RemindDialog'
import { SendSprint } from './components/SendSprint'
import { TaskRow, type RowActions } from './components/TaskRow'
import { TaskSheet } from './components/TaskSheet'
import { useActivity } from './lib/activity'
import { getJSON, todayISO } from './lib/api'
import { company, outgoing } from './lib/apply'
import { friendlyDate, friendlyDateTime } from './lib/dates'
import { LANGS } from './lib/langs'
import { EMPTY_PROFILE, profileText, useProfile } from './lib/profile'
import { useRemember } from './lib/remember'
import { useRoutines } from './lib/routines'
import { newTask, usePref, useTasks, type Task } from './lib/store'
import { byUrgency, laneOf, statusOf, type Lane, type Status } from './lib/tasks'
import { useAgents } from './lib/useAgents'
import { useReminders } from './lib/useReminders'

const LANES: { id: Exclude<Lane, 'done'>; title: string; help: string }[] = [
  { id: 'attention', title: 'Your turn', help: 'One small thing each' },
  { id: 'working', title: 'Pendy is on it', help: 'You can close this tab' },
  { id: 'pendy', title: 'Pendy can do these', help: 'Tick one and it starts' },
  { id: 'you', title: 'Only you can do these', help: 'Pendy keeps the time' },
]

interface Health {
  key_set: boolean
  push_key: string
  email: boolean
}

/** What is open on top of the list. The first kind acts on one task. */
type Dialog = { kind: 'sheet' | 'send' | 'stuck' | 'concept' | 'mock'; id: string } | { kind: 'profile' | 'remind' } | { kind: 'job'; post: string } | null

/** One page: say what you're avoiding at the top, and watch it get done underneath. */
export default function App() {
  const { tasks, add, update, remove } = useTasks()
  const [lang, setLang] = usePref<string>('lang', 'en-IN')
  const [profile, setProfile] = useProfile()
  const { log } = useActivity()
  const [health, setHealth] = useState<Health | null>(null)
  const [offline, setOffline] = useState(false)
  const [toast, setToast] = useState('')
  const [summary, setSummary] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const close = () => setDialog(null)

  useEffect(() => {
    getJSON<Health>('/api/health')
      .then(setHealth)
      .catch(() => setOffline(true))
  }, [])

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), 4500)
  }, [])

  const agents = useAgents({
    tasks,
    lang,
    profile: profileText(profile),
    update,
    add,
    remove,
    note: log,
    remember: (facts) => setProfile((p) => ({ ...(p ?? EMPTY_PROFILE), memory: { ...p?.memory, ...facts } })),
    visible: dialog?.kind === 'sheet' ? dialog.id : null,
  })
  const remember = useRemember({ tasks, lang, pushKey: health?.push_key ?? '', update })
  useReminders({ tasks, lang, update, flash, remembered: remember.active, onSendDue: (t) => setDialog((d) => d ?? { kind: 'send', id: t.id }) })
  useRoutines({ profile, tasks, lang, update, note: log, flash })

  // A tapped notification lands on its task, in this tab or a new one.
  useEffect(() => {
    const show = (id?: string | null) => {
      if (id) setDialog({ kind: 'sheet', id })
    }
    const url = new URL(location.href)
    if (url.searchParams.has('task')) {
      show(url.searchParams.get('task'))
      history.replaceState(null, '', '/')
    }
    const onMessage = (e: MessageEvent<{ open?: string }>) => show(e.data?.open)
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [])

  const lanes = useMemo(() => {
    const out: Record<Lane, { task: Task; status: Status }[]> = { attention: [], working: [], pendy: [], you: [], done: [] }
    for (const task of [...tasks].sort(byUrgency)) {
      const status = statusOf(task, task.id in agents.working)
      out[laneOf(task, status)].push({ task, status })
    }
    out.done.sort((a, b) => (b.task.doneAt ?? 0) - (a.task.doneAt ?? 0))
    return out
  }, [tasks, agents.working])

  function captured(c: Captured) {
    for (const t of [...c.tasks].reverse()) add(t)
    setSummary(c.summary)
  }

  function finish(t: Task) {
    update(t.id, { done: true, doneAt: Date.now() })
    flash(`Done: ${t.title}. One less thing.`)
  }

  /** They sent it. An application gets a follow-up a week later, so nobody has to remember it. */
  function sent(t: Task) {
    close()
    update(t.id, { sentAt: Date.now() })
    finish(t)
    if (t.kind !== 'application') return
    const msg = outgoing(t)
    const at = new Date()
    at.setDate(at.getDate() + 7)
    const due = todayISO(at)
    const who = company(t)
    const to = msg?.to ? ` to ${msg.to}` : ''
    add(
      newTask({
        title: `Follow up: ${who}`,
        who: 'pendy',
        due,
        remindAt: `${due}T10:00`,
        tags: ['follow-up'],
        followUpOf: t.id,
        source: t.source,
        agentGoal: `Write a short, polite follow-up email (under 90 words) about my ${t.job?.role ? `${t.job.role} ` : ''}application at ${who}, sent on ${todayISO()}${to}. Ask if they need anything else from me. Prepare it as an email${to}.`,
      }),
    )
    flash(`Sent. Pendy will bring up a follow-up on ${friendlyDate(due)}.`)
  }

  function drop(t: Task) {
    if (!window.confirm(`Remove "${t.title}"?`)) return
    close()
    for (const x of tasks) if (x.id === t.id || (x.parentId === t.id && !x.done)) remove(x.id)
  }

  /** "I don't know how to start": Pendy turns it into a short checklist instead of leaving them with it. */
  function unstick(t: Task) {
    close()
    const agentGoal = `I keep avoiding this and don't know how to start: ${t.title}. Write me a short, concrete checklist of the steps, the first one doable in 2 minutes, and what to keep ready. General steps only, no invented facts.`
    update(t.id, { agentGoal })
    agents.start({ ...t, agentGoal })
  }

  const on: RowActions = {
    start: agents.start,
    answer: agents.answer,
    open: (t) => setDialog({ kind: 'sheet', id: t.id }),
    send: (t) => setDialog({ kind: 'send', id: t.id }),
    toggle: (t) => (t.done ? update(t.id, { done: false, doneAt: undefined, sentAt: undefined }) : finish(t)),
    stuck: (t) => setDialog({ kind: 'stuck', id: t.id }),
    practise: (t) => {
      if (t.kind === 'coding') window.open(t.link, '_blank', 'noreferrer')
      else setDialog({ kind: t.kind === 'mock' ? 'mock' : 'concept', id: t.id })
    },
    remind: (t, when) => update(t.id, { remindAt: when, reminded: undefined }),
  }

  const openTask = dialog && 'id' in dialog ? tasks.find((t) => t.id === dialog.id) : undefined
  const kind = openTask ? dialog?.kind : undefined
  const empty = tasks.length === 0
  const nudgeable = !remember.active && remember.push === 'off' && tasks.some((t) => !t.done && t.remindAt)

  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex max-w-2xl items-center gap-1 px-4 py-3">
        <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Mascot size={28} still /> Pendy
        </span>
        <span className="flex-1" />
        <Select value={lang} onValueChange={setLang}>
          <SelectTrigger size="sm" className="border-0 bg-transparent shadow-none" aria-label="Language Pendy speaks">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LANGS.map((l) => (
              <SelectItem key={l.code} value={l.code}>
                {l.native}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon" onClick={() => setDialog({ kind: 'remind' })} aria-label="Reminders" title="Reminders">
          {remember.active ? <BellRingIcon className="text-brand" /> : <BellIcon />}
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setDialog({ kind: 'profile' })} aria-label="What Pendy knows about you" title="What Pendy knows about you">
          <UserIcon />
        </Button>
      </header>

      <main className="mx-auto max-w-2xl space-y-8 px-4 pb-24">
        {(offline || health?.key_set === false) && (
          <p className="rounded-xl bg-warn-soft px-4 py-2 text-sm text-destructive" role="alert">
            {offline ? 'Pendy is waking up. Reload in a few seconds.' : "This server has no Sarvam API key yet, so Pendy can't think."}
          </p>
        )}
        <Capture lang={lang} small={!empty} onTasks={captured} onJob={(post) => setDialog({ kind: 'job', post })} />

        {summary && !empty && (
          <div className="flex items-start gap-3" role="status">
            <Mascot mood="happy" size={36} />
            <p className="rounded-2xl rounded-tl-sm bg-accent px-4 py-2 text-accent-foreground">{summary}</p>
          </div>
        )}

        {nudgeable && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed px-4 py-3">
            <BellIcon className="size-5 shrink-0 text-brand" />
            <p className="min-w-0 flex-1 text-sm">
              <b>You'll forget this tab.</b> Let Pendy nudge you on this device, even when it's closed.
            </p>
            <Button size="sm" variant="outline" className="rounded-full" onClick={() => setDialog({ kind: 'remind' })}>
              Remind me
            </Button>
          </div>
        )}

        {LANES.map(({ id, title, help }) =>
          lanes[id].length === 0 ? null : (
            <section key={id} aria-label={title}>
              <div className="mb-2 flex min-h-8 items-center gap-2 px-1">
                <h2 className="mb-0 text-base font-semibold">{title}</h2>
                <span className="text-sm text-muted-foreground">{help}</span>
                {id === 'pendy' && lanes.pendy.length > 1 && (
                  <Button size="sm" className="ml-auto rounded-full" onClick={() => lanes.pendy.forEach((x) => agents.start(x.task))}>
                    <SparklesIcon /> Do all {lanes.pendy.length}
                  </Button>
                )}
              </div>
              <ul className="space-y-2">
                {lanes[id].map(({ task, status }) => (
                  <TaskRow key={task.id} task={task} lane={id} status={status} working={agents.working[task.id] ?? ''} lang={task.lang ?? lang} on={on} />
                ))}
              </ul>
            </section>
          ),
        )}

        {lanes.done.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="group flex items-center gap-2 px-1 text-sm text-muted-foreground hover:text-foreground">
              <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" />
              {lanes.done.length} no longer on your mind
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="mt-2 space-y-2">
                {lanes.done.map(({ task, status }) => (
                  <TaskRow key={task.id} task={task} lane="done" status={status} working="" lang={lang} on={on} />
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      </main>

      {dialog?.kind === 'remind' && <RemindDialog remember={remember} canEmail={!!health?.email} onClose={close} />}
      {dialog?.kind === 'job' && (
        <JobDialog
          lang={lang}
          profile={profile ?? EMPTY_PROFILE}
          initial={dialog.post}
          onClose={close}
          onReady={(t) => {
            add(t)
            close()
            agents.start(t)
          }}
        />
      )}
      {dialog?.kind === 'profile' && (
        <ProfileDialog
          profile={profile}
          onClose={close}
          onSave={(p) => {
            setProfile(p)
            close()
            flash('Saved. Pendy will use it.')
          }}
        />
      )}
      {openTask && kind === 'sheet' && (
        <TaskSheet
          task={openTask}
          status={statusOf(openTask, openTask.id in agents.working)}
          working={agents.working[openTask.id] ?? ''}
          lang={openTask.lang ?? lang}
          onClose={close}
          onAnswer={(a) => agents.answer(openTask, a)}
          onRedo={() => agents.redo(openTask)}
          onSend={() => on.send(openTask)}
          onRemove={() => drop(openTask)}
        />
      )}
      {openTask && kind === 'send' && (
        <SendSprint
          key={openTask.id}
          task={openTask}
          lang={openTask.lang ?? lang}
          onUpdate={(p) => update(openTask.id, p)}
          onSent={() => sent(openTask)}
          onLater={(when) => {
            update(openTask.id, (t) => ({ remindAt: when, reminded: undefined, laterCount: t.laterCount + 1 }))
            close()
            flash(`Okay. Pendy will bring it up ${friendlyDateTime(when)}.`)
          }}
          onClose={close}
        />
      )}
      {openTask && kind === 'stuck' && (
        <LaterModal
          task={openTask}
          lang={openTask.lang ?? lang}
          onClose={close}
          onUpdate={(p) => update(openTask.id, p)}
          onDone={() => {
            close()
            finish(openTask)
          }}
          onProgress={(k) => log(k === 'plan' ? `Planned a time for "${openTask.title}".` : `You started "${openTask.title}".`)}
          onAgent={() => unstick(openTask)}
        />
      )}
      {openTask && kind === 'concept' && (
        <ConceptDialog
          task={openTask}
          lang={lang}
          role={profile?.role ?? ''}
          onClose={close}
          onDone={() => {
            close()
            finish(openTask)
          }}
        />
      )}
      {openTask && kind === 'mock' && (
        <MockDialog
          profile={profile ?? EMPTY_PROFILE}
          lang={lang}
          onClose={close}
          onAnswered={() => {
            close()
            finish(openTask)
          }}
        />
      )}

      {toast && (
        <div
          className="fixed bottom-6 left-1/2 z-[60] w-max max-w-[90vw] -translate-x-1/2 rounded-2xl bg-primary px-5 py-2.5 text-center text-sm text-primary-foreground shadow-lg"
          role="status"
        >
          {toast}
        </div>
      )}
    </div>
  )
}
