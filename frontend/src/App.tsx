import { BellIcon, BellRingIcon, ChevronDownIcon, SearchIcon, SparklesIcon, UserIcon } from 'lucide-react'
import { LayoutGroup, MotionConfig } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Capture, type Captured } from './components/Capture'
import { ConceptDialog } from './components/ConceptDialog'
import { JobDialog } from './components/JobDialog'
import { LaterModal } from './components/LaterModal'
import { Mascot } from './components/Mascot'
import { MockDialog } from './components/MockDialog'
import { Pixels } from './components/Pixels'
import { ProfileDialog } from './components/ProfileDialog'
import { RemindDialog } from './components/RemindDialog'
import { SendSprint } from './components/SendSprint'
import { Site } from './components/Site'
import { TaskRow, type RowActions } from './components/TaskRow'
import { TaskSheet } from './components/TaskSheet'
import { useActivity } from './lib/activity'
import { cn } from '@/lib/utils'
import { getJSON, hasInvite, todayISO } from './lib/api'
import { company, outgoing } from './lib/apply'
import { friendlyDate, friendlyDateTime } from './lib/dates'
import { LANGS } from './lib/langs'
import { EMPTY_PROFILE, profileText, useProfile } from './lib/profile'
import { SAMPLE_RESUME, SAMPLE_ROLE, SAMPLE_WEAK, sampleNotice } from './lib/samples'
import { useRemember } from './lib/remember'
import { useRoutines } from './lib/routines'
import { newTask, usePref, useTasks, type Task } from './lib/store'
import { byUrgency, laneOf, statusOf, type Lane, type Status } from './lib/tasks'
import { inView, matches, nextTurn, readCopy, saveCopy, type View } from './lib/todo'
import { useAgents } from './lib/useAgents'
import { useReminders } from './lib/useReminders'

const LANES: { id: Exclude<Lane, 'done'>; title: string; help: string }[] = [
  { id: 'attention', title: 'Your turn', help: 'One small thing each' },
  { id: 'working', title: 'Pendy is on it', help: 'You can close this tab' },
  { id: 'pendy', title: 'Pendy can do these', help: 'Tick one and it starts' },
  { id: 'you', title: 'Only you can do these', help: 'Pendy keeps the time' },
]

const VIEWS: [View, string][] = [
  ['all', 'Everything'],
  ['today', 'Today'],
  ['week', 'This week'],
  ['done', 'Done'],
]

interface Health {
  key_set: boolean
  push_key: string
  email: boolean
  invite_only: boolean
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
  const [toast, setToast] = useState<{ text: string; open: boolean; undo?: () => void }>({ text: '', open: false })
  const toastTimer = useRef(0)
  const [draft, setDraft] = useState('')
  const [about, setAbout] = useState(false)
  const [summary, setSummary] = useState('')
  const [view, setView] = useState<View>('all')
  const [find, setFind] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const close = () => setDialog(null)

  useEffect(() => {
    let live = true
    let timer = 0
    const knock = () =>
      getJSON<Health>('/api/health')
        .then((h) => {
          if (!live) return
          setHealth(h)
          setOffline(false)
        })
        .catch(() => {
          if (!live) return
          setOffline(true)
          timer = window.setTimeout(knock, 4000)
        })
    void knock()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])

  const flash = useCallback((msg: string, undo?: () => void) => {
    setToast({ text: msg, open: true, undo })
    clearTimeout(toastTimer.current)
    // Longer lines, like a spoken briefing, stay up long enough to read.
    toastTimer.current = window.setTimeout(() => setToast((t) => ({ ...t, open: false })), Math.max(undo ? 7000 : 4000, msg.length * 60))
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
      if (!inView(task, view) || !matches(task, find)) continue
      const status = statusOf(task, task.id in agents.working)
      out[laneOf(task, status)].push({ task, status })
    }
    out.done.sort((a, b) => (b.task.doneAt ?? 0) - (a.task.doneAt ?? 0))
    return out
  }, [tasks, agents.working, view, find])

  /** Prep days belong to their application, so they sit together instead of flooding the list. */
  const prep = useMemo(() => {
    const groups = new Map<string, typeof lanes.you>()
    for (const x of lanes.you) if (x.task.parentId) groups.set(x.task.parentId, [...(groups.get(x.task.parentId) ?? []), x])
    return [...groups].map(([id, open]) => {
      const all = tasks.filter((t) => t.parentId === id)
      const job = tasks.find((t) => t.id === id)
      return { id, open, done: all.filter((t) => t.done).length, total: all.length, name: job ? company(job) : 'the test' }
    })
  }, [lanes, tasks])

  function captured(c: Captured) {
    for (const t of [...c.tasks].reverse()) add(t)
    setSummary(c.summary)
    setView('all')
    setFind('')
  }

  function finish(t: Task) {
    const next = nextTurn(t)
    update(t.id, { done: true, doneAt: Date.now() })
    if (next) add(next)
    flash(next ? `Done. It comes back ${friendlyDate(next.due)}.` : `Done: ${t.title}. One less thing.`, () => {
      update(t.id, { done: false, doneAt: undefined })
      if (next) remove(next.id)
    })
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
    close()
    const gone = tasks.filter((x) => x.id === t.id || (x.parentId === t.id && !x.done))
    gone.forEach((x) => remove(x.id))
    flash(`Removed: ${t.title}.`, () => [...gone].reverse().forEach(add))
  }

  function clearDone() {
    const gone = tasks.filter((t) => t.done)
    gone.forEach((t) => remove(t.id))
    flash(`Cleared ${gone.length} finished task${gone.length === 1 ? '' : 's'}.`, () => [...gone].reverse().forEach(add))
  }

  async function loadCopy(file: File) {
    try {
      const have = new Set(tasks.map((t) => t.id))
      const extra = (await readCopy(file)).filter((t) => !have.has(t.id))
      extra.reverse().forEach(add)
      flash(extra.length ? `Added ${extra.length} task${extra.length === 1 ? '' : 's'} from your copy.` : 'You already have everything in that copy.')
    } catch (e) {
      flash(e instanceof Error ? e.message : "That file couldn't be read.")
    }
  }

  /** The placement demo: a made-up student, unless there is already a resume, and a made-up campus drive. */
  function samplePlacement() {
    if (!profile?.resume) setProfile((p) => ({ ...(p ?? EMPTY_PROFILE), resume: SAMPLE_RESUME, role: SAMPLE_ROLE, weakTopics: SAMPLE_WEAK }))
    setDialog({ kind: 'job', post: sampleNotice() })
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
    toggle: (t) => {
      if (!t.done) return finish(t)
      update(t.id, { done: false, doneAt: undefined, sentAt: undefined })
      flash(`Back on your list: ${t.title}.`)
    },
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

  /** From anywhere on the page back to the box, with something to say already in it. */
  function tryIt(text: string) {
    setAbout(false)
    if (text) setDraft(text)
    window.scrollTo({ top: 0 })
    document.getElementById('dump')?.focus({ preventScroll: true })
  }
  const count = (v: View) => tasks.filter((t) => inView(t, v)).length
  const nothing = !empty && Object.values(lanes).every((l) => l.length === 0)
  const row = (lane: Lane) => ({ task, status }: { task: Task; status: Status }, i: number) => (
    <TaskRow key={task.id} at={i} task={task} lane={lane} status={status} working={agents.working[task.id] ?? ''} lang={task.lang ?? lang} on={on} />
  )
  const nudgeable = !remember.active && remember.push === 'off' && tasks.some((t) => !t.done && t.remindAt)

  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1] }}>
    <div className="relative isolate flex min-h-dvh flex-col bg-background">
      <div className="dawn -z-10" data-low={!empty} aria-hidden />
      <Pixels column={empty || about ? 1088 : 672} />
      <header className={cn('mx-auto flex w-full flex-wrap items-center gap-1 px-4 py-3', empty ? 'max-w-[68rem] sm:px-5' : 'max-w-2xl')}>
        <span className="flex items-center gap-2 font-heading text-xl tracking-tight">
          <Mascot size={30} still /> Pendy
        </span>
        <span className="flex-1" />
        <Select value={lang} onValueChange={setLang}>
          <SelectTrigger size="sm" className="rounded-full border-0 bg-transparent shadow-none hover:bg-accent" aria-label="Language Pendy speaks">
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

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-8 px-4 pb-16">
        {(offline || health?.key_set === false) && (
          <p className="rounded-xl bg-warn-soft px-4 py-2 text-sm text-destructive" role="alert">
            {offline ? 'Pendy is waking up. This can take a minute.' : "This server has no Sarvam API key yet, so Pendy can't think."}
          </p>
        )}
        {health?.invite_only && !hasInvite() && (
          <p className="rounded-xl bg-accent px-4 py-2 text-sm text-accent-foreground" role="note">
            Look around all you like. To put Pendy to work, open it with the invite link, because it runs on a small shared budget.
          </p>
        )}
        <Capture lang={lang} small={!empty} text={draft} setText={setDraft} onTasks={captured} onJob={(post) => setDialog({ kind: 'job', post })} onSample={samplePlacement} />

        {summary && !empty && (
          <div className="flex items-start gap-3" role="status">
            <Mascot mood="happy" size={36} />
            <p className="rounded-2xl rounded-tl-sm bg-accent px-4 py-2 text-accent-foreground">{summary}</p>
          </div>
        )}

        {nudgeable && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed px-4 py-3">
            <BellIcon className="size-5 shrink-0 text-brand" />
            <p className="min-w-0 flex-1 basis-44 text-sm">
              <b>You'll forget this tab.</b> Let Pendy nudge you on this device, even when it's closed.
            </p>
            <Button size="sm" variant="outline" className="rounded-full" onClick={() => setDialog({ kind: 'remind' })}>
              Remind me
            </Button>
          </div>
        )}

        {!empty && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Which tasks to show">
              {VIEWS.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className={cn('rounded-full px-3 py-1.5 text-sm transition-colors', view === v ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:text-foreground')}
                >
                  {label} <span className="tabular-nums">{count(v)}</span>
                </button>
              ))}
            </div>
            {tasks.length > 5 && (
              <label className="relative ml-auto min-w-36 flex-1 sm:max-w-48">
                <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" className="h-9 rounded-full bg-card pl-9" placeholder="Find a task" aria-label="Find a task" value={find} onChange={(e) => setFind(e.target.value)} />
              </label>
            )}
          </div>
        )}
        {nothing && (
          <div className="flex flex-col items-center gap-3 py-10 text-center text-muted-foreground">
            <Mascot mood={find ? 'worried' : 'happy'} size={72} />
            <p>{find ? `Nothing matches "${find}".` : view === 'done' ? 'Nothing finished yet. The first one is the hardest.' : `Nothing due ${view === 'today' ? 'today' : 'this week'}. Enjoy it.`}</p>
          </div>
        )}

        <LayoutGroup>
        {LANES.map(({ id, title, help }) =>
          lanes[id].every((x) => id === 'you' && x.task.parentId) ? null : (
            <section key={id} aria-label={title}>
              <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 px-1">
                <h2 className="mb-0 text-base">{title}</h2>
                <span className="text-sm text-muted-foreground">{help}</span>
                {id === 'pendy' && lanes.pendy.length > 1 && (
                  <Button size="sm" className="ml-auto rounded-full" onClick={() => lanes.pendy.forEach((x) => agents.start(x.task))}>
                    <SparklesIcon /> Do all {lanes.pendy.length}
                  </Button>
                )}
              </div>
              <ul className="space-y-2">
                {lanes[id].filter((x) => id !== 'you' || !x.task.parentId).map(row(id))}
              </ul>
            </section>
          ),
        )}
        {prep.map((g) => (
          <section key={g.id} aria-label={`Prep for ${g.name}`}>
            <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 px-1">
              <h2 className="mb-0 text-base">Prep for {g.name}</h2>
              <span className="text-sm text-muted-foreground">
                {g.done} of {g.total} done
              </span>
              <span className="ml-auto h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span className="block h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${(100 * g.done) / g.total}%` }} />
              </span>
            </div>
            <ul className="space-y-2">{g.open.slice(0, 3).map(row('you'))}</ul>
            {g.open.length > 3 && (
              <Collapsible>
                <CollapsibleTrigger className="group mt-2 flex items-center gap-2 px-1 text-sm text-muted-foreground hover:text-foreground">
                  <ChevronDownIcon className="size-4 transition-transform group-data-[state=open]:rotate-180" />
                  {g.open.length - 3} more day{g.open.length === 4 ? '' : 's'}
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="mt-2 space-y-2">{g.open.slice(3).map(row('you'))}</ul>
                </CollapsibleContent>
              </Collapsible>
            )}
          </section>
        ))}
        </LayoutGroup>

        {view === 'done' && lanes.done.length > 0 && (
          <section aria-label="Done">
            <div className="mb-2 flex min-h-8 items-center gap-2 px-1">
              <h2 className="mb-0 text-base">Done</h2>
              <span className="text-sm text-muted-foreground">{lanes.done.length === 1 ? 'One less thing' : `${lanes.done.length} fewer things`}</span>
              <Button size="sm" variant="ghost" className="ml-auto rounded-full" onClick={clearDone}>
                Clear them
              </Button>
            </div>
            <ul className="space-y-2">{lanes.done.map(row('done'))}</ul>
          </section>
        )}
      </main>

      {(empty || about) && <Site onTry={tryIt} />}

      <footer className={cn('mx-auto mt-10 flex w-full flex-wrap items-center gap-x-5 gap-y-2 px-4 py-8 text-sm text-muted-foreground', empty || about ? 'max-w-[68rem] sm:px-5' : 'max-w-2xl')}>
        <span>Your list lives in this browser. No account.</span>
        <span className="flex-1" />
        {!empty && (
          <button type="button" className="hover:text-foreground" onClick={() => setAbout((a) => !a)}>
            {about ? 'Hide the tour' : 'How Pendy works'}
          </button>
        )}
        {!empty && (
          <button type="button" className="hover:text-foreground" onClick={() => saveCopy(tasks)}>
            Save a copy
          </button>
        )}
        <label className="cursor-pointer hover:text-foreground focus-within:text-foreground">
          Load a copy
          <input
            type="file"
            className="sr-only"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void loadCopy(f)
            }}
          />
        </label>
        <a className="text-inherit hover:text-foreground" href="https://github.com/Abiram08/Pendy" target="_blank" rel="noreferrer">
          Code on GitHub
        </a>
        <span>Made for the Sarvam Year-End Hackathon. Not an official Sarvam product.</span>
      </footer>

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
          onUpdate={(p) => update(openTask.id, p)}
          onStart={() => agents.start(openTask)}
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

      <div className="toast" data-open={toast.open} role="status">
        {toast.text}
        {toast.undo && (
          <button
            type="button"
            className="ml-3 font-semibold underline underline-offset-4"
            onClick={() => {
              toast.undo?.()
              setToast((x) => ({ ...x, open: false }))
            }}
          >
            Undo
          </button>
        )}
      </div>
    </div>
    </MotionConfig>
  )
}
