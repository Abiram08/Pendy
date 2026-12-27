import { useState } from 'react'
import { postJSON } from '../lib/api'
import { friendlyDate } from '../lib/dates'
import { langName } from '../lib/langs'
import type { Task } from '../lib/store'
import { CheckResult, DraftEditor } from './DraftEditor'
import { JobCard } from './JobDialog'
import type { Reason } from './LaterModal'
import { ErrorNote, ReadAloud, Spinner, errorText } from './ui'
import { RewardPicker } from './Wins'

interface Props {
  task: Task
  lang: string
  onUpdate: (patch: Partial<Task>) => void
  onLater: (start?: Reason) => void
  onAgent: () => void
  onConcept: () => void
  onToggle: () => void
  onDelete: () => void
  onClose: () => void
}

export function TaskPanel({ task, lang, onUpdate, onLater, onAgent, onConcept, onToggle, onDelete, onClose }: Props) {
  const [explained, setExplained] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const src = task.source

  async function explain() {
    if (!src) return
    setBusy(true)
    setErr('')
    try {
      const r = await postJSON<{ text: string }>('/api/translate', { text: src.summary, target: lang })
      setExplained(r.text)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className="panel" aria-label="Task details">
      <div className="panel-head">
        <button type="button" className={`check-box ${task.done ? 'on' : ''}`} onClick={onToggle} aria-label="Toggle done">
          {task.done ? '✓' : ''}
        </button>
        <input className="panel-title" value={task.title} onChange={(e) => onUpdate({ title: e.target.value })} aria-label="Title" />
        <button type="button" className="close static" onClick={onClose} aria-label="Close panel">
          ×
        </button>
      </div>

      <div className="row wrap meta">
        <input type="date" value={task.due ?? ''} onChange={(e) => onUpdate({ due: e.target.value || undefined })} aria-label="Due date" />
        {task.urgency && <span className={`urgency u${task.urgency.level}`}>{task.urgency.label}</span>}
        {task.laterCount > 0 && <span className="later-count">Later ×{task.laterCount}</span>}
        {task.tags.map((t) => (
          <span key={t} className="tag">
            #{t}
          </span>
        ))}
      </div>

      <label className="remind">
        <span>⏰ Remind me (spoken)</span>
        <input
          type="datetime-local"
          value={task.remindAt ?? ''}
          onChange={(e) => onUpdate({ remindAt: e.target.value || undefined, reminded: undefined })}
          aria-label="Reminder time"
        />
      </label>

      <RewardPicker task={task} onChange={(reward) => onUpdate({ reward })} />

      {!task.done && (
        <div className="panel-actions">
          {task.link && (
            <a className="btn primary" href={task.link} target="_blank" rel="noreferrer">
              Open problem
            </a>
          )}
          {task.kind === 'concept' && (
            <button type="button" className="primary" onClick={onConcept}>
              Learn in 5 min
            </button>
          )}
          <button type="button" className={task.link || task.kind === 'concept' ? 'ghost' : 'primary'} onClick={onAgent}>
            {task.agent ? "✨ Open Pendy's work" : '✨ Let Pendy do it'}
          </button>
          <button type="button" className="later-btn" onClick={() => onLater()}>
            Later…
          </button>
          <button type="button" className="ghost" onClick={() => onLater('too_big')}>
            Start with a tiny step
          </button>
        </div>
      )}

      <JobCard task={task} />

      {task.plan && (
        <section>
          <p className="eyebrow">Your plan · {friendlyDate(task.plan.when.slice(0, 10))}</p>
          <p className="step small-step">{task.plan.plan}</p>
        </section>
      )}

      {task.firstStep && !task.steps && (
        <section>
          <p className="eyebrow">First 2-minute step</p>
          <p>{task.firstStep}</p>
        </section>
      )}

      {task.steps && (
        <section>
          <p className="eyebrow">Steps</p>
          <ol>
            <li>
              <b>{task.steps.step}</b>
            </li>
            {task.steps.next_steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      )}

      {src && (
        <section>
          <p className="eyebrow">From {src.issuer || src.name}</p>
          <p>{src.summary}</p>
          <div className="row wrap">
            <ReadAloud text={src.summary} lang={lang === 'en-IN' ? 'en-IN' : lang} />
            {lang !== 'en-IN' && (
              <button type="button" className="ghost" onClick={explain} disabled={busy}>
                {busy ? <Spinner /> : '文'} Explain in {langName(lang)}
              </button>
            )}
          </div>
          {explained && (
            <div className="translated">
              <p>{explained}</p>
              <ReadAloud text={explained} lang={lang} />
            </div>
          )}
          <ErrorNote message={err} />
          {src.keyDates.length > 0 && (
            <>
              <p className="eyebrow">Dates</p>
              <ul className="plain">
                {src.keyDates.map((d) => (
                  <li key={d.label + d.date}>
                    {d.label}: <b>{friendlyDate(d.date) || d.date}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
          {src.amounts.length > 0 && (
            <>
              <p className="eyebrow">Amounts</p>
              <ul className="chips">
                {src.amounts.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </>
          )}
          {(src.requiredDetails.length > 0 || src.documents.length > 0) && (
            <>
              <p className="eyebrow">You'll need</p>
              <ul className="chips">
                {src.requiredDetails.map((d) => (
                  <li key={d.label} title={d.why}>
                    {d.label}
                  </li>
                ))}
                {src.documents.map((d) => (
                  <li key={d} className="doc">
                    📎 {d}
                  </li>
                ))}
              </ul>
            </>
          )}
          <details>
            <summary>Scanned text</summary>
            <pre>{src.text}</pre>
          </details>
        </section>
      )}

      {task.draft && (
        <section>
          <p className="eyebrow">Your draft</p>
          <DraftEditor task={task} lang={lang} onChange={onUpdate} />
        </section>
      )}
      {!task.draft && task.check && <CheckResult check={task.check} />}

      <button type="button" className="link danger" onClick={onDelete}>
        Delete task
      </button>
    </aside>
  )
}
