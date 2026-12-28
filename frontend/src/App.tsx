import { BrainIcon, BriefcaseIcon, CalendarIcon, ClockIcon, FileTextIcon, LockIcon, MicIcon, PlayIcon, SendIcon, SparklesIcon, UnlockIcon, UserIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Suggestion } from '@/components/ai-elements/suggestion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { AgentRun } from './components/AgentRun'
import { BrainDump, type DumpItem } from './components/BrainDump'
import { runInBackground } from './lib/runner'
import { ApplicationsCard } from './components/ApplicationsCard'
import { SendSprint } from './components/SendSprint'
import { company, outgoing, readyToSend, whatReady } from './lib/apply'
import { CommandPalette, type Command } from './components/CommandPalette'
import { DubDialog } from './components/DubDialog'
import { LaterModal, type Reason } from './components/LaterModal'
import { JobDialog } from './components/JobDialog'
import { ProfileDialog } from './components/ProfileDialog'
import { ConceptDialog } from './components/ConceptDialog'
import { TodayCard } from './components/TodayCard'
import { MockDialog } from './components/MockDialog'
import { TaskPanel } from './components/TaskPanel'
import { MicButton, Spinner, errorText } from './components/ui'
import { Celebrate, LevelBar, WinsView } from './components/Wins'
import { Mascot, moodLine, type Mood } from './components/Mascot'
import { ALL_BADGES, earnedBadges, markSeen, seenBadges } from './lib/badges'
import { getJSON, playBase64, postJSON, todayISO } from './lib/api'
import { daysUntil, friendlyDate, friendlyDateTime, parseLine, spokenDate } from './lib/dates'
import { LANGS } from './lib/langs'
import { newTask, usePref, useTasks, type Task, type Urgency } from './lib/store'
import { useWins, type WinEntry } from './lib/wins'
import { profileText, useProfile } from './lib/profile'
import { useActivity } from './lib/activity'
import { useRoutines } from './lib/routines'

type View = 'focus' | 'today' | 'upcoming' | 'done' | 'wins'

const VIEWS: { id: View; label: string }[] = [
  { id: 'focus', label: 'Everything' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'done', label: 'Done' },
  { id: 'wins', label: 'Wins' },
]

const CHEERS = [
  "Done. That's one less thing on your mind.",
  'Finished! Future you says thanks.',
  'Off the list. Nice work.',
]

function rank(t: Task): number {
  const urgent = t.urgency?.level ?? 1
  const d = daysUntil(t.due)
  return -urgent * 100 + (d === null ? 60 : Math.max(-30, Math.min(d, 59)))
}

function inView(t: Task, view: View): boolean {
  const d = daysUntil(t.due)
  if (view === 'wins') return false
  if (view === 'done') return t.done
  if (t.done) return false
  if (view === 'today') return (d !== null && d <= 0) || (t.urgency?.level ?? 0) >= 4
  if (view === 'upcoming') return d !== null && d > 0
  return true
}

function group(t: Task): string {
  const d = daysUntil(t.due)
  if (t.done) return 'Done'
  if (d === null) return 'Anytime'
  if (d < 0) return 'Overdue'
  if (d === 0) return 'Today'
  if (d <= 7) return 'This week'
  return 'Later on'
}

const EXAMPLES = [
  'Write a leave letter to my HOD for 2 and 3 January for my cousin\'s wedding',
  'Split a 2,400 rupee dinner bill between 3 friends and write the WhatsApp message',
  'Write a cold email to a senior at Zoho asking for a referral',
]

const GROUP_ORDER = ['Overdue', 'Today', 'This week', 'Later on', 'Anytime', 'Done']

export default function App() {
  const { tasks, add, update, remove } = useTasks()
  const [lang, setLang] = usePref<string>('lang', 'en-IN')
  const [view, setView] = usePref<View>('view', 'focus')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [agentFor, setAgentFor] = useState<string | null>(null)
  const [dump, setDump] = useState(false)
  /** Tasks the agent is working on in the background, with no window open. */
  const [working, setWorking] = useState<Set<string>>(new Set())
  const [sprintFor, setSprintFor] = useState<string | null>(null)
  const [conceptFor, setConceptFor] = useState<string | null>(null)
  const [mock, setMock] = useState(false)
  const [later, setLater] = useState<{ id: string; start?: Reason } | null>(null)
  const [scan, setScan] = useState(false)
  const [profile, setProfile] = useProfile()
  const activity = useActivity()
  const [editProfile, setEditProfile] = useState(false)
  const [dub, setDub] = useState(false)
  const [palette, setPalette] = useState(false)
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState('')
  const wins = useWins()
  const [celebrate, setCelebrate] = useState<{ entry: WinEntry; reward?: string } | null>(null)
  const [health, setHealth] = useState<{ key_set: boolean; dubbing: boolean } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getJSON<{ key_set: boolean; dubbing: boolean }>('/api/health').then(setHealth).catch(() => setHealth({ key_set: false, dubbing: false }))
  }, [])

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 3500)
  }, [])

  // Spoken reminders while the tab is open. Missed ones from the last 6 hours fire on load.
  const fire = useCallback(
    async (t: Task) => {
      update(t.id, { reminded: t.remindAt })
      const late = Date.now() - new Date(t.remindAt!).getTime() > 6 * 3600000
      if (late) return
      // A booked send slot opens the send sprint straight away: no hunting for the task.
      if (readyToSend(t)) setSprintFor((cur) => cur ?? t.id)
      const hint = t.reward ? `Finish it and you get ${t.reward}` : 'Just start with one small step.'
      if ('Notification' in window && Notification.permission === 'granted') new Notification(`⏰ ${t.title}`, { body: hint })
      flash(`⏰ Time for: ${t.title}`)
      try {
        const r = await postJSON<{ text: string; audio: string }>('/api/remind', {
          title: t.title,
          step: readyToSend(t) ? 'It is all ready. Open Pendy and press Send it, five minutes.' : (t.plan?.first_action ?? t.steps?.step ?? t.firstStep ?? ''),
          reward: t.reward ?? '',
          lang,
        })
        playBase64(r.audio)
        flash(r.text)
      } catch {
        /* the visual reminder already showed */
      }
    },
    [update, lang, flash],
  )

  useEffect(() => {
    const timers = tasks
      .filter((t) => t.remindAt && !t.done && t.reminded !== t.remindAt)
      .map((t) => {
        const ms = new Date(t.remindAt!).getTime() - Date.now()
        if (ms > 86400000) return 0
        return window.setTimeout(() => void fire(t), Math.max(ms, 1500))
      })
    return () => timers.forEach(clearTimeout)
  }, [tasks, fire])

  useRoutines({
    profile,
    tasks,
    log: wins.log,
    lang,
    update,
    note: activity.log,
    flash,
  })

  const { markSeen: markActivitySeen } = activity
  useEffect(() => {
    const t = window.setTimeout(markActivitySeen, 15000)
    return () => clearTimeout(t)
  }, [markActivitySeen])

  const awayNotes = activity.entries.filter((e) => e.at > activity.lastSeen).slice(-4)

  const earned = useMemo(
    () => earnedBadges({ log: wins.log, rewards: wins.rewards, tasks, streak: wins.streak }),
    [wins.log, wins.rewards, tasks, wins.streak],
  )
  useEffect(() => {
    const seen = seenBadges()
    const fresh = ALL_BADGES.filter((b) => earned.has(b.id) && !seen.has(b.id))
    if (fresh.length === 0) return
    markSeen(new Set([...seen, ...fresh.map((b) => b.id)]))
    window.setTimeout(() => flash(`🏅 New badge: ${fresh.map((b) => `${b.icon} ${b.name}`).join(', ')}`), 1200)
  }, [earned, flash])

  const overdue = tasks.find((t) => !t.done && (daysUntil(t.due) ?? 0) < 0)
  const readyApp = tasks
    .filter((t) => readyToSend(t))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))[0]
  const today = new Date().toDateString()
  const wonToday = wins.log.some((e) => new Date(e.at).toDateString() === today)
  const mood: Mood = celebrate || wins.log.some((e) => e.kind === 'done' && new Date(e.at).toDateString() === today)
    ? 'happy'
    : overdue
      ? 'worried'
      : tasks.some((t) => !t.done) && !wonToday
        ? 'sleepy'
        : 'idle'

  const visible = useMemo(
    () => tasks.filter((t) => inView(t, view)).sort((a, b) => rank(a) - rank(b)),
    [tasks, view],
  )
  const groups = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const t of visible) map.set(group(t), [...(map.get(group(t)) ?? []), t])
    return GROUP_ORDER.filter((g) => map.has(g)).map((g) => [g, map.get(g)!] as const)
  }, [visible])

  const current = tasks.find((t) => t.id === selected) ?? null
  const laterTask = tasks.find((t) => t.id === later?.id) ?? null
  const agentTask = tasks.find((t) => t.id === agentFor) ?? null
  const sprintTask = tasks.find((t) => t.id === sprintFor) ?? null
  const conceptTask = tasks.find((t) => t.id === conceptFor) ?? null

  function score(t: Task) {
    postJSON<Urgency>('/api/urgency', { title: t.title, due: t.due ?? '', context: t.tags.join(' ') })
      .then((u) => update(t.id, { urgency: u }))
      .catch(() => undefined)
  }

  function askToNotify() {
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
  }

  function finish(t: Task) {
    update(t.id, { done: true })
    const entry = wins.award('done', t)
    if (entry) setCelebrate({ entry, reward: t.reward })
    else flash(CHEERS[Math.floor(Math.random() * CHEERS.length)])
  }

  /** The application went out: celebrate, and plan the follow-up a week later so nobody has to remember it. */
  function sent(t: Task) {
    const msg = outgoing(t)
    const at = new Date()
    at.setDate(at.getDate() + 7)
    const due = todayISO(at)
    const who = company(t)
    const role = t.job?.role ? `${t.job.role} ` : ''
    update(t.id, { sentAt: Date.now() })
    setSprintFor(null)
    if (t.kind !== 'application') {
      activity.log(`You sent ${whatReady(t)}. One less thing on your mind.`)
      return finish(t)
    }
    add(
      newTask({
        title: `Follow up: ${who}`,
        due,
        remindAt: `${due}T10:00`,
        tags: ['follow-up'],
        followUpOf: t.id,
        source: t.source,
        agentGoal: `Write a short, polite follow-up email (under 90 words) about my ${role}application at ${who}, sent on ${todayISO()}${msg?.to ? ` to ${msg.to}` : ''}. Ask if they need anything else from me. Prepare it as an email${msg?.to ? ` to ${msg.to}` : ''}.`,
      }),
    )
    activity.log(`You sent the ${who} application. I'll remind you to follow up on ${friendlyDate(due)}.`)
    setSprintFor(null)
    finish(t)
  }

  function addFromLine(raw: string, doIt = false) {
    const parsed = parseLine(raw)
    if (!parsed.title) return
    if (parsed.remindAt) askToNotify()
    const t = newTask(parsed)
    add(t)
    score(t)
    setText('')
    if (doIt) setAgentFor(t.id)
  }

  function openJob() {
    if (profile) setScan(true)
    else setEditProfile(true)
  }

  function openMock() {
    if (profile) setMock(true)
    else setEditProfile(true)
  }

  function openAgent(id: string) {
    if (working.has(id)) flash('Pendy is still working on that one. It will show up as ready in a moment.')
    else setAgentFor(id)
  }

  /** Brain dump: add every task, then let the agent work through its own ones, one after another. */
  async function commitDump(items: DumpItem[]) {
    setDump(false)
    const made = items.map((i) =>
      newTask(
        i.who === 'pendy'
          ? { title: i.title, due: i.due || undefined, tags: i.tags, agentGoal: i.goal }
          : { title: i.title, due: i.due || undefined, tags: i.tags, firstStep: i.first_step || undefined, remindAt: i.remind_at || undefined },
      ),
    )
    made.forEach(add)
    if (made.some((t) => t.remindAt)) askToNotify()
    const mine = made.filter((t) => t.agentGoal)
    activity.log(
      `Sorted your brain dump into ${made.length} task${made.length > 1 ? 's' : ''}.` +
        (mine.length ? ` Working on the ${mine.length} I can do myself.` : ' Each one has a first step.'),
    )
    if (!mine.length) return flash('Added. Each one has a tiny first step.')
    flash(`Pendy is on it: ${mine.length} task${mine.length > 1 ? 's' : ''}. Watch them tick off.`)
    setWorking(new Set(mine.map((t) => t.id)))
    let ready = 0
    let asking = 0
    for (const t of mine) {
      wins.award('start', t)
      const run = await runInBackground(t, lang, profileText(profile), {
        onUpdate: (p) => update(t.id, p),
        onAddTasks: (extra) => addMany(extra.map((x) => ({ ...x, parentId: t.id }))),
        onFinished: () => {
          update(t.id, { readyAt: Date.now() })
          activity.log(`Prepared "${t.title}" on my own. It's ready for you to check and send.`)
        },
      })
      if (run.status === 'done') ready++
      if (run.status === 'asking') asking++
      setWorking((w) => {
        const n = new Set(w)
        n.delete(t.id)
        return n
      })
      if (run.status === 'error') break
    }
    flash(
      [ready && `${ready} ready for you to check`, asking && `${asking} need${asking === 1 ? 's' : ''} one answer from you`].filter(Boolean).join(', ') ||
        'Pendy stopped. Open a task to try again.',
    )
  }

  function addMany(items: Partial<Task>[]) {
    for (const item of items) if (item.title) add(newTask({ ...item, title: item.title }))
    if (items.some((i) => i.remindAt)) askToNotify()
  }

  async function addFromVoice(said: string) {
    setBusy('Understanding your task')
    try {
      const r = await postJSON<{ title: string; due: string; tags: string[]; urgency: Urgency }>('/api/task/parse', { text: said, lang })
      // Weekday maths is done here, exactly; the model's date is only used when there's no plain day word.
      const due = spokenDate(said) ?? (r.due || undefined)
      add(newTask({ title: r.title, due, tags: r.tags, urgency: r.urgency }))
      flash(`Added: ${r.title}`)
    } catch (e) {
      flash(errorText(e))
    } finally {
      setBusy('')
    }
  }

  function toggle(t: Task) {
    if (t.done) update(t.id, { done: false })
    else finish(t)
  }

  const commands: Command[] = [
    { id: 'new', label: 'New task, or tell Pendy what to do', hint: 'N', run: () => input.current?.focus() },
    { id: 'dump', label: 'Brain dump: tell Pendy everything you are putting off', hint: 'B', run: () => setDump(true) },
    ...(current && !current.done ? [{ id: 'agent', label: `Let Pendy do it (${current.title})`, hint: 'D', run: () => openAgent(current.id) }] : []),
    { id: 'scan', label: 'Add a job or internship post', hint: 'S', run: () => openJob() },
    { id: 'profile', label: 'Edit my profile (resume, role, weak topics)', run: () => setEditProfile(true) },
    { id: 'mock', label: 'Practice a voice mock question', hint: 'M', run: () => openMock() },
    ...(current && !current.done
      ? [
          { id: 'later', label: `Later… (${current.title})`, hint: 'L', run: () => setLater({ id: current.id }) },
          { id: 'done', label: `Mark done (${current.title})`, hint: 'X', run: () => toggle(current) },
        ]
      : []),
    ...VIEWS.map((v) => ({ id: `view-${v.id}`, label: `Show ${v.label}`, run: () => setView(v.id) })),
    ...(health?.dubbing ? [{ id: 'dub', label: 'Dub a tutorial into my language', run: () => setDub(true) }] : []),
    ...LANGS.map((l) => ({ id: `lang-${l.code}`, label: `Language: ${l.native} (${l.name})`, run: () => setLang(l.code) })),
  ]

  // Keyboard-first: Ctrl+K or / for commands, N new, S scan, J/K move, L later, X done, Esc close.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
        return
      }
      if (e.key === 'Escape') {
        if (palette || later || scan || dub || celebrate || agentFor || sprintFor || editProfile || conceptFor || mock || dump) return
        setSelected(null)
        return
      }
      if (typing || palette || later || scan || dub || celebrate || agentFor || sprintFor || editProfile || conceptFor || mock || dump || e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      const idx = visible.findIndex((t) => t.id === selected)
      if (e.key === '/') {
        e.preventDefault()
        setPalette(true)
      } else if (k === 'n') {
        e.preventDefault()
        input.current?.focus()
      } else if (k === 's') openJob()
      else if (k === 'b') setDump(true)
      else if (k === 'm') openMock()
      else if (k === 'j' || e.key === 'ArrowDown') setSelected(visible[Math.min(idx + 1, visible.length - 1)]?.id ?? null)
      else if (k === 'k' || e.key === 'ArrowUp') setSelected(visible[Math.max(idx - 1, 0)]?.id ?? null)
      else if (k === 'l' && current && !current.done) setLater({ id: current.id })
      else if (k === 'd' && current && !current.done) openAgent(current.id)
      else if (k === 'x' && current) toggle(current)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const preview = parseLine(text)

  return (
    <div className={`app ${current ? 'with-panel' : ''}`}>
      <nav className="side">
        <div className="flex items-center gap-2 text-xl font-extrabold tracking-tight">
          <Mascot still size={30} title="Pendy logo" />
          Pendy
        </div>
        <p className="-mt-2 mb-1 text-sm text-muted-foreground">Your stop-procrastinating agent. It does the work; you just check and send.</p>
        <div className="buddy">
          <Mascot mood={mood} size={64} />
          {readyApp && !celebrate ? (
            <button type="button" className="bubble text-left hover:border-brand" onClick={() => setSprintFor(readyApp.id)}>
              {readyApp.kind === 'application' ? (
                <>
                  Your <b>{company(readyApp)}</b> application is ready.
                </>
              ) : (
                <>
                  <b>{readyApp.title}</b> is ready.
                </>
              )}{' '}
              Five minutes to send it?{' '}
              <span className="font-semibold text-brand">Let's go →</span>
            </button>
          ) : (
            <p className="bubble">{moodLine(mood, overdue?.title)}</p>
          )}
        </div>
        <button type="button" className="levelbar-btn" onClick={() => setView('wins')} aria-label="Your wins">
          <LevelBar wins={wins} />
        </button>
        <ul className="space-y-0.5">
          {VIEWS.map((v) => (
            <li key={v.id}>
              <Button
                variant="ghost"
                className={cn('w-full justify-between font-normal', view === v.id && 'bg-card font-semibold shadow-xs ring-1 ring-border')}
                onClick={() => setView(v.id)}
              >
                {v.label}
                <span className="text-xs text-muted-foreground">{v.id === 'wins' ? `✨${wins.sparks}` : tasks.filter((t) => inView(t, v.id)).length}</span>
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2">
          <Button onClick={() => setDump(true)}>
            <BrainIcon /> Brain dump
          </Button>
          <Button variant="outline" onClick={openJob}>
            <BriefcaseIcon /> Add a job post
          </Button>
          <Button variant="outline" onClick={openMock}>
            <MicIcon /> Voice mock question
          </Button>
          <Button variant="outline" onClick={() => setEditProfile(true)}>
            <UserIcon /> {profile ? 'Your profile' : 'Set up your profile'}
          </Button>
          {health?.dubbing && (
            <Button variant="outline" onClick={() => setDub(true)}>
              <PlayIcon /> Dub a tutorial
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Your language</span>
          <Select value={lang} onValueChange={setLang}>
            <SelectTrigger className="w-full bg-card" aria-label="Your language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGS.map((l) => (
                <SelectItem key={l.code} value={l.code}>
                  {l.native} · {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="keys">
          <kbd>Ctrl</kbd>+<kbd>K</kbd> commands · <kbd>N</kbd> new · <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>L</kbd> later · <kbd>X</kbd> done
        </p>
        <p className="powered">Powered by Sarvam AI</p>
      </nav>

      <main className="main">
        {health && !health.key_set && (
          <p className="mb-4 rounded-lg bg-warn-soft px-4 py-2 text-sm text-destructive">This server has no Sarvam API key yet, so AI features will show an error. Typing tasks still works.</p>
        )}
        <h1 className="text-3xl font-bold tracking-tight">{VIEWS.find((v) => v.id === view)?.label}</h1>
        <p className="mt-1 mb-6 text-muted-foreground">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>

        {view === 'wins' && <WinsView wins={wins} tasks={tasks} earned={earned} activity={activity.entries} />}
        {view !== 'wins' && (
          <>
        {awayNotes.length > 0 && (view === 'focus' || view === 'today') && (
          <Card className="mb-4 gap-2 border-success/30 bg-success-soft py-3">
            <CardContent className="px-4">
            <div className="mb-1 flex items-center">
              <h3 className="flex-1 text-sm font-semibold">Pendy did this for you</h3>
              <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground" onClick={() => setView('wins')}>
                See all
              </Button>
            </div>
            <ul className="space-y-1 text-sm">
              {awayNotes.map((e) => (
                <li key={e.at}>
                  <span className="text-muted-foreground">{new Date(e.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span> {e.text}
                </li>
              ))}
            </ul>
            </CardContent>
          </Card>
        )}
        {(view === 'focus' || view === 'today') && (
          <ApplicationsCard tasks={tasks} onAgent={(t) => openAgent(t.id)} onSend={(t) => setSprintFor(t.id)} />
        )}
        {profile && (view === 'focus' || view === 'today') && (
          <TodayCard
            profile={profile}
            tasks={tasks}
            lang={lang}
            onAdd={add}
            onOpen={(t) => setSelected(t.id)}
            onToggle={toggle}
            onAgent={(t) => openAgent(t.id)}
            onSend={(t) => setSprintFor(t.id)}
            onConcept={(t) => setConceptFor(t.id)}
          />
        )}
        <form
          className="flex items-center gap-2 rounded-xl border bg-card py-1.5 pr-1.5 pl-4 shadow-xs focus-within:border-brand focus-within:ring-3 focus-within:ring-ring/20"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim() === '/') {
              setText('')
              setPalette(true)
            } else addFromLine(text)
          }}
        >
          <SparklesIcon className="size-4 shrink-0 text-brand" aria-hidden />
          <input
            ref={input}
            className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-muted-foreground"
            value={text}
            onChange={(e) => {
              if (e.target.value === '/') {
                setText('')
                setPalette(true)
                return
              }
              setText(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') input.current?.blur()
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                addFromLine(text, true)
              }
            }}
            placeholder="Write a cold email to a senior asking for a referral @friday"
            aria-label="New task"
          />
          <MicButton lang={lang} compact onText={addFromVoice} />
          <Button disabled={!text.trim()} onClick={() => addFromLine(text, true)} title="Ctrl+Enter">
            <SparklesIcon /> Do it
          </Button>
        </form>
        <p className="mt-2 mb-6 flex min-h-6 flex-wrap items-center gap-1.5 text-sm">
          {text.trim() ? (
            <>
              {preview.due && (
                <Badge variant="secondary" className="bg-accent text-accent-foreground">
                  <CalendarIcon /> {friendlyDate(preview.due)}
                </Badge>
              )}
              {preview.remindAt && (
                <Badge variant="secondary" className="bg-accent text-accent-foreground">
                  <ClockIcon /> {friendlyDateTime(preview.remindAt)}
                </Badge>
              )}
              {preview.tags.map((t) => (
                <Badge key={t} variant="secondary" className="bg-accent text-accent-foreground">
                  #{t}
                </Badge>
              ))}
              <span className="text-muted-foreground">Enter adds it to your list · Ctrl+Enter or ✨ Do it and Pendy does it</span>
            </>
          ) : busy ? (
            <Spinner label={busy} />
          ) : (
            <span className="text-muted-foreground">
              Tell Pendy what needs doing and press <b>✨ Do it</b>, or Enter to just add it. <code>@friday</code> date, <code>5pm</code> spoken reminder, <code>#tag</code>, <code>/</code> commands, 🎙 any language
            </span>
          )}
        </p>

        {tasks.length === 0 && (
          <Card className="border-dashed text-center">
            <CardContent className="flex flex-col items-center gap-4 py-4">
            <h2 className="text-xl font-semibold">What have you been putting off?</h2>
            <p className="max-w-md text-muted-foreground">
              Tell Pendy everything at once and it sorts it out: it does the letters, emails, bill splits and applications itself,
              and gives the rest a tiny first step and a reminder. It asks only what it needs, in your language, and you make the final click.
            </p>
            <Button size="lg" onClick={() => setDump(true)}>
              <BrainIcon /> Brain dump everything
            </Button>
            <div className="flex flex-col items-center gap-2">
              {EXAMPLES.map((ex) => (
                <Suggestion key={ex} suggestion={ex} className="h-auto py-1.5 whitespace-normal" onClick={(v) => addFromLine(v, true)}>
                  <SparklesIcon className="text-brand" /> {ex}
                </Suggestion>
              ))}
            </div>
            <Button variant="outline" onClick={openJob}>
              <BriefcaseIcon /> Drop in a job post and let Pendy draft the application
            </Button>
            </CardContent>
          </Card>
        )}

        {groups.map(([name, list]) => (
          <section key={name}>
            <h3 className="mt-6 mb-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{name}</h3>
            <ul>
              {list.map((t) => (
                <li
                  key={t.id}
                  className={cn(
                    'group/task flex items-center gap-3 rounded-lg px-2 py-1 hover:bg-foreground/[0.03]',
                    t.id === selected && 'bg-card ring-1 ring-border',
                  )}
                >
                  <Checkbox
                    checked={t.done}
                    onCheckedChange={() => toggle(t)}
                    aria-label={t.done ? 'Mark not done' : 'Mark done'}
                    className="size-5 rounded-md data-[state=checked]:border-success data-[state=checked]:bg-success"
                  />
                  <button type="button" className="flex min-w-0 flex-1 flex-col gap-0.5 py-1.5 text-left" onClick={() => setSelected(t.id === selected ? null : t.id)}>
                    <span className={cn('text-[15px]', t.done && 'text-muted-foreground line-through')}>{t.title}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      {t.due && <span className={cn((daysUntil(t.due) ?? 1) < 0 && 'font-semibold text-destructive')}>{friendlyDate(t.due)}</span>}
                      {t.urgency && !t.done && <UrgencyBadge u={t.urgency} />}
                      {t.remindAt && !t.done && (
                        <span className="inline-flex items-center gap-1">
                          <ClockIcon className="size-3" /> {friendlyDateTime(t.remindAt)}
                        </span>
                      )}
                      {t.reward && (
                        <span className="inline-flex items-center gap-1">
                          {t.done ? <UnlockIcon className="size-3" /> : <LockIcon className="size-3" />} {t.reward}
                        </span>
                      )}
                      {t.source && (
                        <span className="inline-flex items-center gap-1">
                          <FileTextIcon className="size-3" /> scanned
                        </span>
                      )}
                      {working.has(t.id) && <Spinner label="Pendy is working on it" />}
                      {t.agent?.status === 'done' && <span className="font-semibold text-accent-foreground">✨ Pendy did the work</span>}
                      {t.agent?.status === 'asking' && <span className="font-semibold text-accent-foreground">✨ Pendy needs you</span>}
                      {t.draft && !t.agent && <span>✎ draft</span>}
                      {t.plan && <span>◷ planned</span>}
                      {t.laterCount > 0 && <span className="font-semibold text-accent-foreground">Later ×{t.laterCount}</span>}
                      {t.tags.filter((g) => g !== 'scanned').map((g) => (
                        <span key={g}>#{g}</span>
                      ))}
                    </span>
                  </button>
                  {!t.done && (
                    <span
                      className={cn(
                        'flex gap-1.5 opacity-0 transition-opacity group-hover/task:opacity-100 focus-within:opacity-100 max-md:opacity-100',
                        t.id === selected && 'opacity-100',
                      )}
                    >
                      {readyToSend(t) ? (
                        <Button size="sm" onClick={() => setSprintFor(t.id)}>
                          <SendIcon /> Send it
                        </Button>
                      ) : (
                        <Button size="sm" disabled={working.has(t.id)} onClick={() => openAgent(t.id)} title="Let Pendy do it (D)">
                          <SparklesIcon /> {t.agent ? 'Open' : 'Do it'}
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" className="bg-accent text-accent-foreground hover:bg-accent/70" onClick={() => setLater({ id: t.id })}>
                        Later
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {tasks.length > 0 && visible.length === 0 && <p className="py-4 text-muted-foreground">Nothing here. Enjoy it.</p>}
          </>
        )}
      </main>

      {current && (
        <TaskPanel
          task={current}
          lang={lang}
          onUpdate={(p) => {
            if (p.remindAt) askToNotify()
            update(current.id, p)
          }}
          onLater={(start) => setLater({ id: current.id, start })}
          onAgent={() => openAgent(current.id)}
          onConcept={() => setConceptFor(current.id)}
          onToggle={() => toggle(current)}
          onDelete={() => {
            remove(current.id)
            setSelected(null)
          }}
          onClose={() => setSelected(null)}
        />
      )}

      {laterTask && later && (
        <LaterModal
          task={laterTask}
          lang={lang}
          start={later.start}
          onClose={() => setLater(null)}
          onUpdate={(p) => update(laterTask.id, p)}
          onDone={() => {
            setLater(null)
            finish(laterTask)
          }}
          onAward={(kind) => {
            const e = wins.award(kind, laterTask)
            if (e) flash(`+${e.points} ✨ ${kind === 'plan' ? 'Planned. ' : 'You started. '}That counts.`)
          }}
          onAgent={() => {
            setLater(null)
            openAgent(laterTask.id)
          }}
        />
      )}
      {scan && profile && (
        <JobDialog
          lang={lang}
          profile={profile}
          onClose={() => setScan(false)}
          onReady={(t) => {
            add(t)
            setScan(false)
            setSelected(t.id)
            setAgentFor(t.id)
          }}
        />
      )}
      {editProfile && (
        <ProfileDialog
          profile={profile}
          onClose={() => setEditProfile(false)}
          onSave={(p) => {
            const first = !profile
            setProfile(p)
            setEditProfile(false)
            flash('Profile saved.')
            if (first) setScan(true)
          }}
        />
      )}
      {mock && profile && (
        <MockDialog
          profile={profile}
          lang={lang}
          onClose={() => setMock(false)}
          onAnswered={(question) => {
            const e = wins.award('practice', newTask({ id: `mock:${question}`, title: `Mock: ${question.slice(0, 60)}` }))
            if (e) flash(`+${e.points} ✨ Mock answered. That counts.`)
          }}
        />
      )}
      {conceptTask && (
        <ConceptDialog
          task={conceptTask}
          lang={lang}
          role={profile?.role ?? ''}
          onClose={() => setConceptFor(null)}
          onDone={() => {
            setConceptFor(null)
            finish(conceptTask)
          }}
        />
      )}
      {agentTask && (
        <AgentRun
          key={agentTask.id}
          task={agentTask}
          lang={lang}
          profile={profileText(profile)}
          onUpdate={(p) => update(agentTask.id, p)}
          onAddTasks={(items) => addMany(items.map((i) => ({ ...i, parentId: agentTask.id })))}
          onClearAdded={() => tasks.filter((t) => t.parentId === agentTask.id && !t.done).forEach((t) => remove(t.id))}
          onSend={() => {
            setAgentFor(null)
            setSprintFor(agentTask.id)
          }}
          onRemember={(facts) => {
            if (!profile) return
            setProfile({ ...profile, memory: { ...(profile.memory ?? {}), ...facts } })
            activity.log(`Remembered ${Object.keys(facts).length} detail${Object.keys(facts).length > 1 ? 's' : ''} you gave, so I won't ask again.`)
          }}
          onFinished={() => {
            update(agentTask.id, { readyAt: Date.now() })
            activity.log(`Prepared "${agentTask.title}". It's ready for you to review and send.`)
          }}
          onStart={() => {
            const e = wins.award('start', agentTask)
            if (e) flash(`+${e.points} ✨ Pendy started. That counts.`)
          }}
          onDone={() => {
            setAgentFor(null)
            finish(agentTask)
          }}
          onClose={() => setAgentFor(null)}
        />
      )}
      {sprintTask && (
        <SendSprint
          key={sprintTask.id}
          task={sprintTask}
          onUpdate={(p) => update(sprintTask.id, p)}
          onSent={() => sent(sprintTask)}
          onLater={(when) => {
            askToNotify()
            update(sprintTask.id, (t) => ({ remindAt: when, reminded: undefined, laterCount: t.laterCount + 1 }))
            setSprintFor(null)
            flash(`Okay. Pendy will remind you ${friendlyDateTime(when)}. Five minutes then.`)
          }}
          onClose={() => setSprintFor(null)}
        />
      )}
      {dump && <BrainDump lang={lang} onClose={() => setDump(false)} onCommit={(items) => void commitDump(items)} />}
      {celebrate && <Celebrate entry={celebrate.entry} reward={celebrate.reward} wins={wins} onClose={() => setCelebrate(null)} />}
      {dub && <DubDialog lang={lang} onClose={() => setDub(false)} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {toast && (
        <div
          className="fixed bottom-6 left-1/2 z-[60] max-w-[90vw] -translate-x-1/2 rounded-full bg-primary px-5 py-2.5 text-sm text-primary-foreground shadow-lg"
          role="status"
        >
          {toast}
        </div>
      )}
    </div>
  )
}

const URGENCY_TONE = [
  'bg-muted text-muted-foreground',
  'bg-sky-50 text-sky-800',
  'bg-amber-50 text-amber-800',
  'bg-accent text-accent-foreground',
  'bg-warn-soft text-destructive',
]

function UrgencyBadge({ u }: { u: Urgency }) {
  return (
    <Badge variant="secondary" className={cn('rounded-full px-2 py-0 text-[11px]', URGENCY_TONE[u.level] ?? URGENCY_TONE[0])}>
      {u.label}
    </Badge>
  )
}
