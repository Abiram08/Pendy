import { useState } from 'react'
import { postForm, postJSON, todayISO } from '../lib/api'
import { friendlyDate } from '../lib/dates'
import type { Source, Task, Urgency } from '../lib/store'
import { newTask } from '../lib/store'
import { ErrorNote, Modal, Spinner, errorText } from './ui'

interface Notice {
  title: string
  due: string
  issuer: string
  summary: string
  required_details: { label: string; why: string }[]
  documents_to_attach: string[]
  key_dates: { label: string; date: string }[]
  amounts: string[]
  first_step: string
  urgency: Urgency
  source_text: string
}

const SAMPLE = '/sample-scholarship-notice.pdf'

export function ScanDialog({
  lang,
  sample,
  onClose,
  onAdd,
}: {
  lang: string
  sample?: boolean
  onClose: () => void
  onAdd: (t: Task, agent?: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [name, setName] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [local, setLocal] = useState('')

  async function scan(file: File) {
    setBusy(true)
    setErr('')
    setName(file.name)
    try {
      const n = await postForm<Notice>('/api/scan', { file, lang, today: todayISO() })
      setNotice(n)
      setTitle(n.title)
      setDue(n.due)
      if (lang !== 'en-IN')
        postJSON<{ text: string }>('/api/translate', { text: n.summary, target: lang, source: 'en-IN' })
          .then((r) => setLocal(r.text))
          .catch(() => undefined)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function useSample() {
    const res = await fetch(SAMPLE)
    const blob = await res.blob()
    await scan(new File([blob], 'sample-scholarship-notice.pdf', { type: 'application/pdf' }))
  }

  function add(agent = false) {
    if (!notice) return
    const source: Source = {
      name,
      text: notice.source_text,
      summary: notice.summary,
      issuer: notice.issuer,
      requiredDetails: notice.required_details,
      documents: notice.documents_to_attach,
      keyDates: notice.key_dates,
      amounts: notice.amounts,
    }
    onAdd(
      newTask({
        title: title.trim() || notice.title,
        due: due || undefined,
        tags: ['scanned'],
        urgency: notice.urgency,
        source,
        firstStep: notice.first_step,
      }),
      agent,
    )
  }

  return (
    <Modal onClose={onClose} label="Scan a notice">
      <p className="eyebrow">Scan to task · Sarvam Document AI</p>
      {!notice && (
        <>
          <h2>Got a notice, form or bill?</h2>
          <p className="muted">Pendy reads it in any Indian language, finds the deadline and what you need, and makes it a task.</p>
          <label className={`drop ${busy ? 'busy' : ''}`}>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              capture="environment"
              disabled={busy}
              onChange={(e) => e.target.files?.[0] && void scan(e.target.files[0])}
            />
            {busy ? (
              <Spinner label={`Reading ${name}… this can take 20-40 seconds`} />
            ) : (
              <span>
                <b>Choose a file</b> or take a photo
                <br />
                <small className="muted">PDF, PNG or JPG, up to 5 MB</small>
              </span>
            )}
          </label>
          {!busy && (
            <button type="button" className={sample ? 'primary' : 'ghost'} onClick={useSample}>
              Try the sample scholarship notice
            </button>
          )}
          <ErrorNote message={err} />
        </>
      )}
      {notice && (
        <div className="preview">
          <h2>Here's what I found</h2>
          <label className="field">
            <span>Task</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="row wrap">
            <label className="field">
              <span>Due</span>
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <span className={`urgency u${notice.urgency.level}`}>{notice.urgency.label}</span>
            {due && <span className="muted">{friendlyDate(due)}</span>}
          </div>
          {local && <p className="local">{local}</p>}
          <p className={local ? 'muted small' : ''}>{notice.summary}</p>
          {notice.required_details.length > 0 && (
            <>
              <p className="eyebrow">You'll need</p>
              <ul className="chips">
                {notice.required_details.map((d) => (
                  <li key={d.label} title={d.why}>
                    {d.label}
                  </li>
                ))}
                {notice.documents_to_attach.map((d) => (
                  <li key={d} className="doc">
                    📎 {d}
                  </li>
                ))}
              </ul>
            </>
          )}
          {notice.first_step && (
            <p className="first-step">
              <b>First 2-minute step:</b> {notice.first_step}
            </p>
          )}
          <div className="row">
            <button type="button" className="ghost" onClick={() => setNotice(null)}>
              Scan another
            </button>
            <button type="button" className="ghost" onClick={() => add()}>
              Just add it
            </button>
            <button type="button" className="primary" onClick={() => add(true)}>
              ✨ Add and let Pendy do it
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
