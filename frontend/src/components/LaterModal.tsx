import { useEffect, useRef, useState } from 'react'
import { audioName, playBase64, postForm, postJSON, todayISO } from '../lib/api'
import { LANGS } from '../lib/langs'
import type { Question, Task } from '../lib/store'
import { useRecorder } from '../lib/useRecorder'
import { DraftEditor, runCheck } from './DraftEditor'
import { ErrorNote, MicButton, Modal, ReadAloud, Spinner, errorText } from './ui'

export type Reason = 'too_big' | 'dont_know' | 'dont_feel' | 'not_today'

const REASONS: { id: Reason; icon: string; label: string; help: string }[] = [
  { id: 'too_big', icon: '⛰', label: "It's too big", help: 'Get one tiny first step' },
  { id: 'dont_know', icon: '?', label: "I don't know how", help: 'Pendy writes the first draft' },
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
}

function RewardNudge({ task }: { task: Task }) {
  if (!task.reward) return null
  return <p className="reward-nudge">🔒 Finish it and you get <b>{task.reward}</b></p>
}

function context(task: Task): string {
  return task.source ? `${task.source.summary}\n\n${task.source.text}` : ''
}

export function LaterModal({ task, lang, start, onClose, onUpdate, onDone, onAward }: Props) {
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
    setStage(reason)
  }

  return (
    <Modal onClose={onClose} wide={stage === 'dont_know'} label="Later">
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
            <button type="button" className="ghost" disabled={!ready} onClick={() => setStage('too_big')}>
              Actually, give me a tiny step
            </button>
            <button type="button" className="primary" disabled={!ready} onClick={() => setStage('why')}>
              Why am I putting it off?
            </button>
          </div>
        </div>
      )}

      {stage === 'why' && <WhyStage lang={lang} onPick={choose} />}
      {stage === 'too_big' && <TooBig task={task} lang={lang} onUpdate={onUpdate} onDone={onDone} onAward={onAward} />}
      {stage === 'dont_know' && <DontKnow task={task} lang={lang} onUpdate={onUpdate} onDone={onDone} onAward={onAward} />}
      {stage === 'dont_feel' && <Session task={task} lang={lang} onDone={onDone} onClose={onClose} onAward={onAward} />}
      {stage === 'not_today' && <NotToday task={task} lang={lang} onUpdate={onUpdate} onClose={onClose} onAward={onAward} />}
      {stage !== 'pause' && stage !== 'why' && (
        <button type="button" className="link back" onClick={() => setStage('why')}>
          ← a different reason
        </button>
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
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="…or say it in your own words, in any language" />
        <MicButton lang={lang} compact onText={classify} />
        <button type="submit" className="ghost" disabled={busy || !text.trim()}>
          {busy ? <Spinner /> : 'Go'}
        </button>
      </form>
      <ErrorNote message={err} />
    </div>
  )
}

// ---------- It's too big ----------

const DREAD = ['😌', '🙂', '😐', '😟', '😫']

function TooBig({ task, lang, onUpdate, onDone, onAward }: Omit<Props, 'onClose' | 'start'>) {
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
      <button type="button" className="primary" onClick={get} disabled={busy}>
        {busy ? <Spinner label="Finding your first step" /> : steps ? 'Smaller, please' : 'Show me one step'}
      </button>
      <ErrorNote message={err} />
      {steps && (
        <div className="step-card">
          <p className="step">{steps.step}</p>
          <p className="muted">{steps.why}</p>
          <div className="row wrap">
            <ReadAloud text={`${steps.step}. ${steps.why}`} lang={lang} />
            {timer === null ? (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setTimer(120)
                  onAward('start')
                }}
              >
                ▶ Start 2 minutes
              </button>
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
          <button type="button" className="ghost" onClick={onDone}>
            ✓ Mark the whole task done
          </button>
        </div>
      )}
    </div>
  )
}

// ---------- I don't know how ----------

function DontKnow({ task, lang, onUpdate, onDone, onAward }: Omit<Props, 'onClose' | 'start'>) {
  const [questions, setQuestions] = useState<Question[] | null>(task.questions ?? null)
  const [answers, setAnswers] = useState<Record<string, string>>(task.answers ?? {})
  const [draftLang, setDraftLang] = useState('en-IN')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    if (questions) return
    let live = true
    setBusy('Working out what I need from you')
    postJSON<{ questions: Question[] }>('/api/later/questions', { title: task.title, context: context(task), lang })
      .then((r) => {
        if (!live) return
        setQuestions(r.questions)
        onUpdate({ questions: r.questions })
      })
      .catch((e) => live && setErr(errorText(e)))
      .finally(() => live && setBusy(''))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function answer(id: string, value: string) {
    const next = { ...answers, [id]: value }
    setAnswers(next)
    onUpdate({ answers: next })
  }

  async function write() {
    setErr('')
    try {
      setBusy('Writing your draft with Sarvam 105B')
      const draft = await postJSON<{ subject: string; body: string }>('/api/later/draft', {
        title: task.title,
        context: context(task),
        answers,
        lang: draftLang,
      })
      onUpdate({ draft, check: undefined })
      onAward('start')
      setBusy('Double-checking dates and amounts')
      const check = await runCheck({ ...task, answers }, draft.body)
      onUpdate({ check })
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <div>
      <h2>Let's write it together.</h2>
      {!task.draft && (
        <>
          <p className="muted">Answer what you can, typed or spoken in your language. Skip what you don't know.</p>
          {questions?.map((q) => (
            <label key={q.id} className="question">
              <span>{q.question}</span>
              <span className="row">
                <input value={answers[q.id] ?? ''} placeholder={q.hint} onChange={(e) => answer(q.id, e.target.value)} />
                <MicButton lang={lang} compact onText={(t) => answer(q.id, t)} />
              </span>
            </label>
          ))}
          {questions && (
            <div className="row wrap">
              <span className="muted">Write it in</span>
              <select value={draftLang} onChange={(e) => setDraftLang(e.target.value)} aria-label="Draft language">
                {LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.native}
                  </option>
                ))}
              </select>
              <button type="button" className="primary" onClick={write} disabled={!!busy}>
                Write my draft
              </button>
            </div>
          )}
        </>
      )}
      {busy && <Spinner label={busy} />}
      <ErrorNote message={err} />
      {task.draft && (
        <>
          <DraftEditor task={task} lang={lang} onChange={onUpdate} />
          <div className="row wrap">
            <button type="button" className="ghost" onClick={() => onUpdate({ draft: undefined, check: undefined })}>
              Start over
            </button>
            <button type="button" className="primary" onClick={onDone}>
              ✓ I sent it. Mark done
            </button>
          </div>
        </>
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
          <button
            type="button"
            className="primary"
            onClick={() => {
              if (!running) onAward('start')
              setRunning(!running)
            }}
          >
            {running ? 'Pause' : left === 600 ? '▶ Start 10 minutes' : '▶ Resume'}
          </button>
        )}
        {running && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setRunning(false)
              setEnded(true)
            }}
          >
            I'm done early
          </button>
        )}
      </div>
      {finished && !checkin && (
        <div className="checkin">
          <p>
            <b>How did it go?</b> Tell Pendy in a sentence, in your language.
          </p>
          <button type="button" className={`mic big ${rec.recording ? 'live' : ''}`} onClick={talk} disabled={busy}>
            {busy ? <Spinner label="Listening back" /> : rec.recording ? `■ Stop (${rec.seconds}s)` : '🎙 Voice check-in'}
          </button>
        </div>
      )}
      {checkin && (
        <div className="checkin">
          <p className="muted">You said: “{checkin.heard}”</p>
          <p className="pep">{checkin.reply}</p>
          <div className="row center">
            {checkin.progress >= 0.5 && (
              <button type="button" className="primary" onClick={onDone}>
                ✓ Mark done
              </button>
            )}
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setCheckin(null)
                setEnded(false)
                setLeft(600)
                setRunning(true)
              }}
            >
              10 more minutes
            </button>
            <button type="button" className="ghost" onClick={onClose}>
              Stop for now
            </button>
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
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <label className="field grow">
          <span>Where will you be?</span>
          <input value={where} onChange={(e) => setWhere(e.target.value)} placeholder="at my desk after breakfast" />
        </label>
      </div>
      <button type="button" className="primary" onClick={make} disabled={busy || !when}>
        {busy ? <Spinner label="Making your plan" /> : 'Make my if-then plan'}
      </button>
      <ErrorNote message={err} />
      {plan && (
        <div className="step-card">
          <p className="step">{plan.plan}</p>
          <div className="row wrap">
            <ReadAloud text={plan.plan} lang={lang} />
            <button type="button" className="ghost" onClick={() => icsFile(task, plan.when, plan.plan)}>
              📅 Add to calendar
            </button>
            <button type="button" className="primary" onClick={onClose}>
              Deal. See you then
            </button>
          </div>
          <p className="muted small">Pendy will say it out loud at that time if this tab is open. The calendar file works even when it isn't.</p>
        </div>
      )}
    </div>
  )
}
