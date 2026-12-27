import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AgentRun } from './components/AgentRun'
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
import { getJSON, playBase64, postJSON } from './lib/api'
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
  'Write a cold email to a senior at Zoho asking for a referral',
  'Make a 7-day plan to revise graphs before my coding test on 10 January',
  'Write a follow-up email for the internship I applied to last week',
]

const GROUP_ORDER = ['Overdue', 'Today', 'This week', 'Later on', 'Anytime', 'Done']

export default function App() {
  const { tasks, add, update, remove } = useTasks()
  const [lang, setLang] = usePref<string>('lang', 'en-IN')
  const [view, setView] = usePref<View>('view', 'focus')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [agentFor, setAgentFor] = useState<string | null>(null)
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
      const hint = t.reward ? `Finish it and you get ${t.reward}` : 'Just start with one small step.'
      if ('Notification' in window && Notification.permission === 'granted') new Notification(`⏰ ${t.title}`, { body: hint })
      flash(`⏰ Time for: ${t.title}`)
      try {
        const r = await postJSON<{ text: string; audio: string }>('/api/remind', {
          title: t.title,
          step: t.plan?.first_action ?? t.steps?.step ?? t.firstStep ?? '',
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
    ...(current && !current.done ? [{ id: 'agent', label: `Let Pendy do it (${current.title})`, hint: 'D', run: () => setAgentFor(current.id) }] : []),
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
        if (palette || later || scan || dub || celebrate || agentFor || editProfile || conceptFor || mock) return
        setSelected(null)
        return
      }
      if (typing || palette || later || scan || dub || celebrate || agentFor || editProfile || conceptFor || mock || e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      const idx = visible.findIndex((t) => t.id === selected)
      if (e.key === '/') {
        e.preventDefault()
        setPalette(true)
      } else if (k === 'n') {
        e.preventDefault()
        input.current?.focus()
      } else if (k === 's') openJob()
      else if (k === 'm') openMock()
      else if (k === 'j' || e.key === 'ArrowDown') setSelected(visible[Math.min(idx + 1, visible.length - 1)]?.id ?? null)
      else if (k === 'k' || e.key === 'ArrowUp') setSelected(visible[Math.max(idx - 1, 0)]?.id ?? null)
      else if (k === 'l' && current && !current.done) setLater({ id: current.id })
      else if (k === 'd' && current && !current.done) setAgentFor(current.id)
      else if (k === 'x' && current) toggle(current)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const preview = parseLine(text)

  return (
    <div className={`app ${current ? 'with-panel' : ''}`}>
      <nav className="side">
        <div className="brand">
          <span className="logo" aria-hidden>
            ◔
          </span>
          Pendy
        </div>
        <p className="tagline">Your placement-prep agent. It does the setup; you just start.</p>
        <div className="buddy">
          <Mascot mood={mood} />
          <p className="bubble">{moodLine(mood, overdue?.title)}</p>
        </div>
        <button type="button" className="levelbar-btn" onClick={() => setView('wins')} aria-label="Your wins">
          <LevelBar wins={wins} />
        </button>
        <ul className="views">
          {VIEWS.map((v) => (
            <li key={v.id}>
              <button type="button" className={view === v.id ? 'active' : ''} onClick={() => setView(v.id)}>
                {v.label}
                <span className="count">{v.id === 'wins' ? `✨${wins.sparks}` : tasks.filter((t) => inView(t, v.id)).length}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="side-actions">
          <button type="button" className="primary" onClick={openJob}>
            + Add a job post
          </button>
          <button type="button" className="ghost" onClick={openMock}>
            Voice mock question
          </button>
          <button type="button" className="ghost" onClick={() => setEditProfile(true)}>
            {profile ? 'Your profile' : 'Set up your profile'}
          </button>
          {health?.dubbing && (
            <button type="button" className="ghost" onClick={() => setDub(true)}>
              ▶ Dub a tutorial
            </button>
          )}
        </div>
        <label className="lang">
          <span>Your language</span>
          <select value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native} · {l.name}
              </option>
            ))}
          </select>
        </label>
        <p className="keys">
          <kbd>Ctrl</kbd>+<kbd>K</kbd> commands · <kbd>N</kbd> new · <kbd>J</kbd>/<kbd>K</kbd> move · <kbd>L</kbd> later · <kbd>X</kbd> done
        </p>
        <p className="powered">Powered by Sarvam AI</p>
      </nav>

      <main className="main">
        {health && !health.key_set && (
          <p className="banner">This server has no Sarvam API key yet, so AI features will show an error. Typing tasks still works.</p>
        )}
        <h1>{VIEWS.find((v) => v.id === view)?.label}</h1>
        <p className="date">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>

        {view === 'wins' && <WinsView wins={wins} tasks={tasks} earned={earned} activity={activity.entries} />}
        {view !== 'wins' && (
          <>
        {awayNotes.length > 0 && (view === 'focus' || view === 'today') && (
          <section className="away">
            <div className="row">
              <h3>Pendy did this for you</h3>
              <span className="grow" />
              <button type="button" className="link small" onClick={() => setView('wins')}>
                See all
              </button>
            </div>
            <ul className="plain">
              {awayNotes.map((e) => (
                <li key={e.at}>
                  <span className="muted">{new Date(e.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span> {e.text}
                </li>
              ))}
            </ul>
          </section>
        )}
        {profile && (view === 'focus' || view === 'today') && (
          <TodayCard
            profile={profile}
            tasks={tasks}
            lang={lang}
            onAdd={add}
            onOpen={(t) => setSelected(t.id)}
            onToggle={toggle}
            onAgent={(t) => setAgentFor(t.id)}
            onConcept={(t) => setConceptFor(t.id)}
          />
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim() === '/') {
              setText('')
              setPalette(true)
            } else addFromLine(text)
          }}
        >
          <span className="box" aria-hidden />
          <input
            ref={input}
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
          <button type="button" className="primary do-it" disabled={!text.trim()} onClick={() => addFromLine(text, true)} title="Ctrl+Enter">
            ✨ Do it
          </button>
        </form>
        <p className="composer-hint">
          {text.trim() ? (
            <>
              {preview.due && <span className="chip">📅 {friendlyDate(preview.due)}</span>}
              {preview.remindAt && <span className="chip">⏰ {friendlyDateTime(preview.remindAt)}</span>}
              {preview.tags.map((t) => (
                <span key={t} className="chip">
                  #{t}
                </span>
              ))}
              <span className="muted">Enter adds it to your list · Ctrl+Enter or ✨ Do it and Pendy does it</span>
            </>
          ) : busy ? (
            <Spinner label={busy} />
          ) : (
            <span className="muted">
              Tell Pendy what needs doing and press <b>✨ Do it</b>, or Enter to just add it. <code>@friday</code> date, <code>5pm</code> spoken reminder, <code>#tag</code>, <code>/</code> commands, 🎙 any language
            </span>
          )}
        </p>

        {tasks.length === 0 && (
          <div className="empty-state">
            <h2>What placement task have you been putting off?</h2>
            <p className="muted">
              Drop in a job post and Pendy checks your eligibility, spots missing skills and drafts the application.
              Or tell it any task. It asks only what it needs, in your language, and you make the final click.
            </p>
            <div className="examples">
              {EXAMPLES.map((ex) => (
                <button type="button" key={ex} className="chip-btn" onClick={() => addFromLine(ex, true)}>
                  ✨ {ex}
                </button>
              ))}
            </div>
            <button type="button" className="primary" onClick={openJob}>
              Drop in a job post and let Pendy draft the application
            </button>
          </div>
        )}

        {groups.map(([name, list]) => (
          <section key={name} className="group">
            <h3>{name}</h3>
            <ul className="tasks">
              {list.map((t) => (
                <li key={t.id} className={`task ${t.id === selected ? 'selected' : ''} ${t.done ? 'done' : ''}`}>
                  <button type="button" className={`check-box ${t.done ? 'on' : ''}`} onClick={() => toggle(t)} aria-label={t.done ? 'Mark not done' : 'Mark done'}>
                    {t.done ? '✓' : ''}
                  </button>
                  <button type="button" className="task-main" onClick={() => setSelected(t.id === selected ? null : t.id)}>
                    <span className="task-title">{t.title}</span>
                    <span className="task-meta">
                      {t.due && <span className={`due ${(daysUntil(t.due) ?? 1) < 0 ? 'late' : ''}`}>{friendlyDate(t.due)}</span>}
                      {t.urgency && !t.done && <span className={`urgency u${t.urgency.level}`}>{t.urgency.label}</span>}
                      {t.remindAt && !t.done && <span className="tag">⏰ {friendlyDateTime(t.remindAt)}</span>}
                      {t.reward && <span className="tag">{t.done ? '🔓' : '🔒'} {t.reward}</span>}
                      {t.source && <span className="tag">📄 scanned</span>}
                      {t.agent?.status === 'done' && <span className="tag agent-tag">✨ Pendy did the work</span>}
                      {t.agent?.status === 'asking' && <span className="tag agent-tag">✨ Pendy needs you</span>}
                      {t.draft && !t.agent && <span className="tag">✎ draft</span>}
                      {t.plan && <span className="tag">◷ planned</span>}
                      {t.laterCount > 0 && <span className="later-count">Later ×{t.laterCount}</span>}
                      {t.tags.filter((g) => g !== 'scanned').map((g) => (
                        <span key={g} className="tag">
                          #{g}
                        </span>
                      ))}
                    </span>
                  </button>
                  {!t.done && (
                    <span className="row-actions">
                      <button type="button" className="do-btn small" onClick={() => setAgentFor(t.id)} title="Let Pendy do it (D)">
                        ✨ {t.agent ? 'Open' : 'Do it'}
                      </button>
                      <button type="button" className="later-btn small" onClick={() => setLater({ id: t.id })}>
                        Later
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {tasks.length > 0 && visible.length === 0 && <p className="muted pad">Nothing here. Enjoy it.</p>}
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
          onAgent={() => setAgentFor(current.id)}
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
            setAgentFor(laterTask.id)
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
          onAddTasks={addMany}
          onRemember={(facts) => {
            if (!profile) return
            setProfile({ ...profile, memory: { ...(profile.memory ?? {}), ...facts } })
            activity.log(`Remembered ${Object.keys(facts).length} detail${Object.keys(facts).length > 1 ? 's' : ''} you gave, so I won't ask again.`)
          }}
          onFinished={() => activity.log(`Prepared "${agentTask.title}". It's ready for you to review and send.`)}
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
      {celebrate && <Celebrate entry={celebrate.entry} reward={celebrate.reward} wins={wins} onClose={() => setCelebrate(null)} />}
      {dub && <DubDialog lang={lang} onClose={() => setDub(false)} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
