import { useEffect, useRef, useState } from 'react'
import { audioName, playBase64, postForm, postJSON, todayISO } from '../lib/api'
import type { Task } from '../lib/store'
import { useRecorder } from '../lib/useRecorder'
import { ErrorNote, MicButton, Modal, ReadAloud, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MicIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export type Reason = 'too_big' | 'dont_know' | 'dont_feel' | 'not_today'

const REASONS: { id: Reason; icon: string; label: string; help: string }[] = [
  { id: 'too_big', icon: '⛰', label: "It's too big", help: 'Get one tiny first step' },
  { id: 'dont_know', icon: '✨', label: "I don't know how", help: 'Pendy does it for you' },
  { id: 'dont_feel', icon: '☁', label: "I don't feel like it", help: 'Just 10 minutes, with a voice check-in' },
  { id: 'not_today', icon: '◷', label: 'Not today', help: 'Pick exactly when, as an if-then plan' },
]

interface Props {
  task: Task
  lang: string
  start?: Reason
  onClose: () => void
  onUpdate: (patch: Partial<Task> | ((t: Task) => Partial<Task>)) => void
  onDone: () => void
  onAward: (kind: 'start' | 'plan') => void
  onAgent: () => void
}

function RewardNudge({ task }: { task: Task }) {
  if (!task.reward) return null
  return <p className="reward-nudge">🔒 Finish it and you get <b>{task.reward}</b></p>
}

function context(task: Task): string {
  return task.source ? `${task.source.summary}\n\n${task.source.text}` : ''
}

export function LaterModal({ task, lang, start, onClose, onUpdate, onDone, onAward, onAgent }: Props) {
  const [stage, setStage] = useState<'pause' | 'why' | Reason>(start ?? 'pause')
  const [ready, setReady] = useState(false)
  const counted = useRef(false)

  useEffect(() => {
    if (stage !== 'pause') return
    const t = window.setTimeout(() => setReady(true), 3000)
    return () => clearTimeout(t)
  }, [stage])

  function choose(reason: Reason) {
    if (!counted.current) {
      counted.current = true
      onUpdate((t) => ({ laterCount: t.laterCount + 1 }))
    }
    if (reason === 'dont_know') return onAgent()
    setStage(reason)
  }

  return (
    <Modal onClose={onClose} label="Later">
      <p className="eyebrow">Later · {task.title}</p>

      {stage === 'pause' && (
        <div className="pause">
          <div className={`breath ${ready ? 'still' : ''}`} aria-hidden />
          <h2>Pause for a breath.</h2>
          <p className="muted">
            {task.laterCount > 0
              ? `You've pushed this ${task.laterCount} time${task.laterCount > 1 ? 's' : ''}. That's okay. Let's see what's in the way.`
              : "Before you push it off, let's see what's in the way."}
          </p>
          <div className={`row center fade ${ready ? 'in' : ''}`}>
            <Button variant="outline" type="button" disabled={!ready} onClick={() => setStage('too_big')}>
              Actually, give me a tiny step
            </Button>
            <Button type="button" disabled={!ready} onClick={() => setStage('why')}>
              Why am I putting it off?
            </Button>
          </div>
        </div>
      )}

      {stage === 'why' && <WhyStage lang={lang} onPick={choose} />}
      {stage === 'too_big' && <TooBig task={task} lang={lang} onUpdate={onUpdate} onDone={onDone} onAward={onAward} />}
      {stage === 'dont_feel' && <Session task={task} lang={lang} onDone={onDone} onClose={onClose} onAward={onAward} />}
      {stage === 'not_today' && <NotToday task={task} lang={lang} onUpdate={onUpdate} onClose={onClose} onAward={onAward} />}
      {stage !== 'pause' && stage !== 'why' && (
        <Button variant="link" className="mt-4 h-auto p-0 text-muted-foreground" type="button" onClick={() => setStage('why')}>
          ← a different reason
        </Button>
      )}
    </Modal>
  )
}

function WhyStage({ lang, onPick }: { lang: string; onPick: (r: Reason) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function classify(said: string) {
    setText(said)
    setBusy(true)
    setErr('')
    try {
      const r = await postJSON<{ reason: Reason }>('/api/later/reason', { text: said })
      onPick(r.reason)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <h2>What's making you put it off?</h2>
      <div className="reasons">
        {REASONS.map((r) => (
          <button type="button" key={r.id} className="reason" onClick={() => onPick(r.id)}>
            <span className="reason-icon">{r.icon}</span>
            <span>
              <b>{r.label}</b>
              <small>{r.help}</small>
            </span>
          </button>
        ))}
      </div>
      <form
        className="row say"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) void classify(text.trim())
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="…or say it in your own words, in any language" />
        <MicButton lang={lang} compact onText={classify} />
        <Button variant="outline" type="submit" disabled={busy || !text.trim()}>
          {busy ? <Spinner /> : 'Go'}
        </Button>
      </form>
      <ErrorNote message={err} />
    </div>
  )
}

// ---------- It's too big ----------

const DREAD = ['😌', '🙂', '😐', '😟', '😫']

function TooBig({ task, lang, onUpdate, onDone, onAward }: Omit<Props, 'onClose' | 'start' | 'onAgent'>) {
  const [dread, setDread] = useState(3)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [timer, setTimer] = useState<number | null>(null)
  const steps = task.steps

  useEffect(() => {
    if (timer === null || timer <= 0) return
    const t = window.setTimeout(() => setTimer(timer - 1), 1000)
    return () => clearTimeout(t)
  }, [timer])

  async function get() {
    setBusy(true)
    setErr('')
    try {
      const r = await postJSON<NonNullable<Task['steps']>>('/api/later/step', {
        title: task.title,
        context: context(task),
        lang,
        dread,
      })
      onUpdate({ steps: r })
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <h2>Let's make it small.</h2>
      <RewardNudge task={task} />
      <label className="dread">
        <span>How much are you dreading it?</span>
        <input type="range" min={1} max={5} value={dread} onChange={(e) => setDread(Number(e.target.value))} />
        <span className="dread-face">{DREAD[dread - 1]}</span>
      </label>
      <p className="muted small">More dread means a smaller first step.</p>
      <Button type="button" onClick={get} disabled={busy}>
        {busy ? <Spinner label="Finding your first step" /> : steps ? 'Smaller, please' : 'Show me one step'}
      </Button>
      <ErrorNote message={err} />
      {steps && (
        <div className="step-card">
          <p className="step">{steps.step}</p>
          <p className="muted">{steps.why}</p>
          <div className="row wrap">
            <ReadAloud text={`${steps.step}. ${steps.why}`} lang={lang} />
            {timer === null ? (
              <Button
                type="button"
                onClick={() => {
                  setTimer(120)
                  onAward('start')
                }}
              >
                ▶ Start 2 minutes
              </Button>
            ) : timer > 0 ? (
              <span className="timer small-timer">
                {Math.floor(timer / 60)}:{String(timer % 60).padStart(2, '0')}
              </span>
            ) : (
              <span className="win">Two minutes done. You started. 🎉</span>
            )}
          </div>
          {steps.next_steps.length > 0 && (
            <>
              <p className="eyebrow">Then</p>
              <ol>
                {steps.next_steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </>
          )}
          <Button variant="outline" type="button" onClick={onDone}>
            ✓ Mark the whole task done
          </Button>
        </div>
      )}
    </div>
  )
}

// ---------- I don't feel like it ----------

function Session({
  task,
  lang,
  onDone,
  onClose,
  onAward,
}: {
  task: Task
  lang: string
  onDone: () => void
  onClose: () => void
  onAward: Props['onAward']
}) {
  const [pep, setPep] = useState('')
  const [left, setLeft] = useState(600)
  const [running, setRunning] = useState(false)
  const [ended, setEnded] = useState(false)
  const [checkin, setCheckin] = useState<{ heard: string; reply: string; progress: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const rec = useRecorder()

  useEffect(() => {
    let live = true
    postJSON<{ text: string; audio: string }>('/api/later/pep', { title: task.title, lang })
      .then((r) => {
        if (!live) return
        setPep(r.text)
        playBase64(r.audio)
      })
      .catch((e) => live && setErr(errorText(e)))
    return () => {
      live = false
    }
  }, [task.title, lang])

  useEffect(() => {
    if (!running || left <= 0) return
    const t = window.setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(t)
  }, [running, left])

  const finished = ended || left <= 0

  async function talk() {
    if (rec.recording) return rec.stop()
    setErr('')
    try {
      const blob = await rec.start()
      if (!blob) return
      setBusy(true)
      const r = await postForm<{ heard: string; reply: string; progress: number; audio: string }>(
        '/api/later/checkin',
        { audio: blob, title: task.title, lang },
        audioName(blob),
      )
      setCheckin(r)
      playBase64(r.audio)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="session">
      <h2>Just 10 minutes. You can stop after.</h2>
      <RewardNudge task={task} />
      {pep ? <p className="pep">“{pep}”</p> : !err && <Spinner label="Pendy is getting ready" />}
      <div className={`timer ${running ? 'running' : ''}`}>
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
      </div>
      <div className="row center">
        {left > 0 && !ended && (
          <Button
            type="button"
            onClick={() => {
              if (!running) onAward('start')
              setRunning(!running)
            }}
          >
            {running ? 'Pause' : left === 600 ? '▶ Start 10 minutes' : '▶ Resume'}
          </Button>
        )}
        {running && (
          <Button variant="outline"
            type="button"
            onClick={() => {
              setRunning(false)
              setEnded(true)
            }}
          >
            I'm done early
          </Button>
        )}
      </div>
      {finished && !checkin && (
        <div className="checkin">
          <p>
            <b>How did it go?</b> Tell Pendy in a sentence, in your language.
          </p>
          <Button
            size="lg"
            variant={rec.recording ? 'destructive' : 'outline'}
            className={cn('rounded-full', rec.recording && 'animate-pulse')}
            onClick={talk}
            disabled={busy}
          >
            {busy ? <Spinner label="Listening back" /> : rec.recording ? `■ Stop (${rec.seconds}s)` : <><MicIcon /> Voice check-in</>}
          </Button>
        </div>
      )}
      {checkin && (
        <div className="checkin">
          <p className="muted">You said: “{checkin.heard}”</p>
          <p className="pep">{checkin.reply}</p>
          <div className="row center">
            {checkin.progress >= 0.5 && (
              <Button type="button" onClick={onDone}>
                ✓ Mark done
              </Button>
            )}
            <Button variant="outline"
              type="button"
              onClick={() => {
                setCheckin(null)
                setEnded(false)
                setLeft(600)
                setRunning(true)
              }}
            >
              10 more minutes
            </Button>
            <Button variant="outline" type="button" onClick={onClose}>
              Stop for now
            </Button>
          </div>
        </div>
      )}
      <ErrorNote message={err} />
    </div>
  )
}

// ---------- Not today ----------

function tomorrowAt10(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return `${todayISO(d)}T10:00`
}

function icsFile(task: Task, when: string, plan: string) {
  const start = new Date(when)
  const end = new Date(start.getTime() + 30 * 60000)
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const esc = (s: string) => s.replace(/[,;\\]/g, (c) => `\\${c}`).replace(/\n/g, '\\n')
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Pendy//EN',
    'BEGIN:VEVENT',
    `UID:${task.id}@pendy`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${esc(task.title)}`,
    `DESCRIPTION:${esc(plan)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT5M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(task.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }))
  Object.assign(document.createElement('a'), { href: url, download: 'pendy-plan.ics' }).click()
  URL.revokeObjectURL(url)
}

function NotToday({
  task,
  lang,
  onUpdate,
  onClose,
  onAward,
}: {
  task: Task
  lang: string
  onUpdate: Props['onUpdate']
  onClose: () => void
  onAward: Props['onAward']
}) {
  const [when, setWhen] = useState(task.plan?.when ?? tomorrowAt10())
  const [where, setWhere] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const plan = task.plan

  async function make() {
    setBusy(true)
    setErr('')
    try {
      const nice = new Date(when).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
      const r = await postJSON<{ plan: string; first_action: string }>('/api/later/plan', {
        title: task.title,
        when: nice,
        where,
        lang,
      })
      onUpdate({
        plan: { ...r, when },
        remindAt: when,
        due: task.due && task.due < when.slice(0, 10) ? task.due : when.slice(0, 10),
      })
      onAward('plan')
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <h2>Okay, not today. So exactly when?</h2>
      <p className="muted">A specific time and place makes it far more likely to happen.</p>
      <div className="row wrap">
        <label className="field">
          <span>When</span>
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <label className="field grow">
          <span>Where will you be?</span>
          <Input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="at my desk after breakfast" />
        </label>
      </div>
      <Button type="button" onClick={make} disabled={busy || !when}>
        {busy ? <Spinner label="Making your plan" /> : 'Make my if-then plan'}
      </Button>
      <ErrorNote message={err} />
      {plan && (
        <div className="step-card">
          <p className="step">{plan.plan}</p>
          <div className="row wrap">
            <ReadAloud text={plan.plan} lang={lang} />
            <Button variant="outline" type="button" onClick={() => icsFile(task, plan.when, plan.plan)}>
              📅 Add to calendar
            </Button>
            <Button type="button" onClick={onClose}>
              Deal. See you then
            </Button>
          </div>
          <p className="muted small">Pendy will say it out loud at that time if this tab is open. The calendar file works even when it isn't.</p>
        </div>
      )}
    </div>
  )
}
