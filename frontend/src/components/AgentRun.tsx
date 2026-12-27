import { useCallback, useEffect, useRef, useState } from 'react'
import { playBase64 } from '../lib/api'
import { messageLink, newAgent, streamAgent, type AgentEvent, type AgentState } from '../lib/agent'
import { friendlyDate, friendlyDateTime } from '../lib/dates'
import { langName } from '../lib/langs'
import type { Task } from '../lib/store'
import { DraftEditor } from './DraftEditor'
import { JobCard } from './JobDialog'
import { Mascot } from './Mascot'
import { ErrorNote, MicButton, Modal, ReadAloud, Spinner, errorText } from './ui'

interface Props {
  task: Task
  lang: string
  profile: string
  onUpdate: (patch: Partial<Task>) => void
  onAddTasks: (items: Partial<Task>[]) => void
  onStart: () => void
  onRemember: (facts: Record<string, string>) => void
  onFinished: (summary: string) => void
  onDone: () => void
  onClose: () => void
}

function context(task: Task): string {
  return task.source ? `${task.source.summary}\n\n${task.source.text}` : ''
}

export function AgentRun({ task, lang, profile, onUpdate, onAddTasks, onStart, onRemember, onFinished, onDone, onClose }: Props) {
  const [run, setRun] = useState<AgentState>(() => task.agent ?? newAgent(task.agentGoal ?? task.title))
  const [thinking, setThinking] = useState(false)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const runRef = useRef(run)
  const started = useRef(false)
  const bottom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    runRef.current = run
    onUpdate({ agent: run })
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run])

  const push = (e: AgentEvent, patch: Partial<AgentState> = {}) =>
    setRun((r) => ({ ...r, ...patch, events: [...r.events, e] }))

  const handle = useCallback(
    (e: AgentEvent) => {
      if (e.type === 'thinking') return setThinking(true)
      setThinking(false)
      switch (e.type) {
        case 'state':
          setRun((r) => ({ ...r, messages: e.messages, docsChecked: e.docs_checked }))
          return
        case 'ask':
          return push(e, { status: 'asking', pendingId: e.id, questions: e.questions })
        case 'document':
          onUpdate({ draft: { subject: e.title, body: e.content }, check: e.check })
          return push(e)
        case 'subtasks':
          onAddTasks(e.items.map((i) => ({ title: i.title, due: i.due || undefined, tags: ['pendy'] })))
          return push(e)
        case 'reminder':
          onAddTasks([{ title: e.note || task.title, due: e.when.slice(0, 10), remindAt: e.when, tags: ['reminder'] }])
          return push(e)
        case 'done':
          if (e.audio) playBase64(e.audio)
          onFinished(e.summary)
          return push({ ...e, audio: undefined }, { status: 'done' })
        case 'error':
          return push(e, { status: 'error' })
        default:
          return push(e)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [task.title],
  )

  const go = useCallback(
    async (extra: { pending_id?: string; answers?: Record<string, string> } = {}) => {
      const r = runRef.current
      setRun((x) => ({ ...x, status: 'running', pendingId: undefined, questions: undefined }))
      setThinking(true)
      try {
        await streamAgent(
          {
            goal: r.goal,
            context: context(task),
            profile,
            due: task.due ?? '',
            lang,
            messages: r.messages,
            facts: r.facts,
            docs_checked: r.docsChecked,
            ...extra,
          },
          handle,
        )
      } catch (err) {
        handle({ type: 'error', message: errorText(err) })
      } finally {
        setThinking(false)
        setRun((x) => (x.status === 'running' ? { ...x, status: 'done' } : x))
      }
    },
    [task, lang, profile, handle],
  )

  useEffect(() => {
    if (started.current || run.status !== 'idle') return
    started.current = true
    onStart()
    void go()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function submitAnswers() {
    const qs = run.questions ?? []
    const filled = Object.fromEntries(Object.entries(answers).filter(([, v]) => v.trim()))
    const pairs: [string, string][] = qs.map((q) => [q.question, filled[q.id] ?? '(skipped)'])
    setRun((r) => ({ ...r, facts: { ...r.facts, ...filled }, events: [...r.events, { type: 'answered', pairs }] }))
    runRef.current = { ...runRef.current, facts: { ...runRef.current.facts, ...filled } }
    const id = run.pendingId
    if (Object.keys(filled).length) onRemember(filled)
    setAnswers({})
    void go({ pending_id: id, answers: filled })
  }

  const busy = run.status === 'running'
  const lastAsk = run.status === 'asking' ? run.questions : undefined

  return (
    <Modal onClose={onClose} wide label="Pendy agent">
      <div className="agent-head">
        <Mascot mood={run.status === 'done' ? 'happy' : run.status === 'error' ? 'worried' : 'idle'} size={48} />
        <div>
          <p className="eyebrow">Pendy is {run.status === 'done' ? 'done' : run.status === 'asking' ? 'waiting for you' : 'on it'}</p>
          <h2>{task.title}</h2>
          {task.due && <p className="muted small">Due {friendlyDate(task.due)}</p>}
        </div>
      </div>
      <JobCard task={task} />

      <ol className="timeline">
        {task.source && (
          <li className="ev">
            <span className="ev-icon">📄</span>
            <span>
              Read {task.job ? 'the job post' : 'the attached document'} from {task.source.issuer || task.source.name}
              {task.job && ' and checked it against your resume'}
            </span>
          </li>
        )}
        {run.events.map((e, i) => (
          <Event key={i} e={e} lang={lang} />
        ))}
        {thinking && (
          <li className="ev">
            <span className="ev-icon">
              <Spinner />
            </span>
            <span className="muted">Pendy is working…</span>
          </li>
        )}
      </ol>

      {lastAsk && (
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault()
            submitAnswers()
          }}
        >
          <p>
            <b>Pendy needs a few details.</b> <span className="muted">Type or speak, in any language. Skip what you don't know.</span>
          </p>
          {lastAsk.map((q) => (
            <label key={q.id} className="question">
              <span>{q.question}</span>
              <span className="row">
                <input
                  value={answers[q.id] ?? ''}
                  placeholder={q.hint}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                />
                <MicButton lang={lang} compact onText={(t) => setAnswers((a) => ({ ...a, [q.id]: t }))} />
              </span>
            </label>
          ))}
          <button type="submit" className="primary">
            Continue
          </button>
        </form>
      )}

      {run.status === 'error' && (
        <button type="button" className="ghost" onClick={() => void go()}>
          ↻ Try again
        </button>
      )}

      {run.status === 'done' && task.draft && (
        <section className="agent-draft">
          <p className="eyebrow">Your document · edit, check, translate or download</p>
          <DraftEditor task={task} lang={lang} onChange={onUpdate} />
        </section>
      )}

      {!busy && (
        <div className="row wrap agent-actions">
          {run.status === 'done' && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const fresh = newAgent(task.agentGoal ?? task.title)
                runRef.current = fresh
                setRun(fresh)
                void go()
              }}
            >
              ↻ Redo from scratch
            </button>
          )}
          <span className="grow" />
          <button type="button" className="ghost" onClick={onClose}>
            Close
          </button>
          {run.status === 'done' && (
            <button type="button" className="primary" onClick={onDone}>
              ✓ I've done the last step
            </button>
          )}
        </div>
      )}
      <div ref={bottom} />
    </Modal>
  )
}

function Event({ e, lang }: { e: AgentEvent; lang: string }) {
  const [open, setOpen] = useState(false)
  switch (e.type) {
    case 'say':
      return (
        <li className="ev">
          <span className="ev-icon">💬</span>
          <span className="muted">{e.text}</span>
        </li>
      )
    case 'ask':
      return (
        <li className="ev">
          <span className="ev-icon">❓</span>
          <span>Asked you {e.questions.length} question{e.questions.length === 1 ? '' : 's'}</span>
        </li>
      )
    case 'answered':
      return (
        <li className="ev">
          <span className="ev-icon">🎙</span>
          <span>
            You answered
            <ul className="plain small">
              {e.pairs.map(([q, a]) => (
                <li key={q}>
                  <span className="muted">{q}</span> {a}
                </li>
              ))}
            </ul>
          </span>
        </li>
      )
    case 'document':
      return (
        <li className="ev">
          <span className="ev-icon">✍️</span>
          <span className="grow">
            Wrote the {e.kind}: <b>{e.title}</b>{' '}
            {e.check &&
              (e.check.ok ? (
                <span className="pill ok">✓ second check passed</span>
              ) : (
                <span className="pill warn" title={e.check.summary}>
                  ⚠ check found {e.check.issues.length} issue{e.check.issues.length === 1 ? '' : 's'}
                </span>
              ))}
            <button type="button" className="link" onClick={() => setOpen(!open)}>
              {open ? 'hide' : 'show'}
            </button>
            {open && <pre className="doc-preview">{e.content}</pre>}
            {e.check && !e.check.ok && open && (
              <ul className="small">
                {e.check.issues.map((i, n) => (
                  <li key={n}>
                    {i.what}: “{i.in_draft}” → “{i.expected}”
                  </li>
                ))}
              </ul>
            )}
          </span>
        </li>
      )
    case 'message':
      return (
        <li className="ev">
          <span className="ev-icon">{e.channel === 'email' ? '✉️' : e.channel === 'sms' ? '📱' : '🟢'}</span>
          <span className="grow">
            Prepared {e.channel === 'whatsapp' ? 'a WhatsApp message' : e.channel === 'email' ? 'an email' : 'a text'}
            {e.to && <> to <b>{e.to}</b></>}
            <div className="msg-card">
              {e.subject && <b>{e.subject}</b>}
              <p>{e.body}</p>
              <div className="row wrap">
                <a className="btn primary" href={messageLink(e)} target="_blank" rel="noreferrer">
                  Open {e.channel === 'whatsapp' ? 'WhatsApp' : e.channel === 'email' ? 'email' : 'Messages'} to send
                </a>
                <button type="button" className="ghost" onClick={() => navigator.clipboard.writeText(e.body)}>
                  Copy
                </button>
              </div>
            </div>
          </span>
        </li>
      )
    case 'subtasks':
      return (
        <li className="ev">
          <span className="ev-icon">➕</span>
          <span>
            Added {e.items.length} task{e.items.length === 1 ? '' : 's'} to your list
            <ul className="plain small">
              {e.items.map((i) => (
                <li key={i.title}>
                  {i.title} {i.due && <span className="muted">· {friendlyDate(i.due)}</span>}
                </li>
              ))}
            </ul>
          </span>
        </li>
      )
    case 'reminder':
      return (
        <li className="ev">
          <span className="ev-icon">⏰</span>
          <span>
            Set a spoken reminder for <b>{friendlyDateTime(e.when)}</b>
            {e.note && <span className="muted"> · {e.note}</span>}
          </span>
        </li>
      )
    case 'calc':
      return (
        <li className="ev">
          <span className="ev-icon">🧮</span>
          <span>
            Calculated <code>{e.expression}</code> = <b>{e.result}</b>
          </span>
        </li>
      )
    case 'translation':
      return (
        <li className="ev">
          <span className="ev-icon">🌐</span>
          <span className="grow">
            Translated to {langName(e.target)}
            <p className="translated">{e.text}</p>
            <ReadAloud text={e.text} lang={e.target} />
          </span>
        </li>
      )
    case 'done':
      return (
        <li className="ev done-ev">
          <span className="ev-icon">✅</span>
          <span className="grow">
            <p>{e.summary}</p>
            {e.next_step && (
              <p className="next-step">
                👉 <b>Your turn:</b> {e.next_step}
              </p>
            )}
            <ReadAloud text={`${e.summary} ${e.next_step}`} lang={lang} label="Hear it" />
          </span>
        </li>
      )
    case 'error':
      return (
        <li className="ev">
          <span className="ev-icon">⚠️</span>
          <ErrorNote message={e.message} />
        </li>
      )
    default:
      return null
  }
}
