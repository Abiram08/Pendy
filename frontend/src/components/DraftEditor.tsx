import { useState } from 'react'
import { postJSON } from '../lib/api'
import { LANGS, langName } from '../lib/langs'
import type { Task } from '../lib/store'
import { ErrorNote, MicButton, ReadAloud, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'

type Check = NonNullable<Task['check']>

export async function runCheck(task: Task, body: string): Promise<Check> {
  return postJSON<Check>('/api/later/check', {
    title: task.title,
    context: task.source?.text ?? '',
    answers: task.answers ?? {},
    draft: body,
  })
}

export function CheckResult({ check }: { check?: Task['check'] }) {
  if (!check) return null
  return (
    <div className={`check ${check.ok ? 'ok' : 'warn'}`}>
      <strong>{check.ok ? '✓ Second check passed' : '⚠ Second check found something'}</strong>
      <span className="muted"> · dates, amounts, names and numbers checked by a second model</span>
      {check.summary && <p>{check.summary}</p>}
      {check.issues.length > 0 && (
        <ul>
          {check.issues.map((i, n) => (
            <li key={n}>
              <b>{i.what}</b>: draft says “{i.in_draft}”, expected “{i.expected}”
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function DraftEditor({
  task,
  lang,
  onChange,
}: {
  task: Task
  lang: string
  onChange: (patch: Partial<Task>) => void
}) {
  const draft = task.draft ?? { subject: '', body: '' }
  const [checking, setChecking] = useState(false)
  const [viewLang, setViewLang] = useState(lang === 'en-IN' ? 'ta-IN' : lang)
  const [translated, setTranslated] = useState('')
  const [translating, setTranslating] = useState(false)
  const [err, setErr] = useState('')

  const setBody = (body: string) => onChange({ draft: { ...draft, body } })

  async function check() {
    setChecking(true)
    setErr('')
    try {
      onChange({ check: await runCheck(task, draft.body) })
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setChecking(false)
    }
  }

  async function translate() {
    setTranslating(true)
    setErr('')
    try {
      const r = await postJSON<{ text: string }>('/api/translate', { text: draft.body, target: viewLang })
      setTranslated(r.text)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setTranslating(false)
    }
  }

  function download() {
    const text = `${draft.subject ? `Subject: ${draft.subject}\n\n` : ''}${draft.body}\n`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `${task.title.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'draft'}.txt`,
    })
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="draft">
      <Input
        className="subject"
        value={draft.subject}
        onChange={(e) => onChange({ draft: { ...draft, subject: e.target.value } })}
        placeholder="Subject"
        aria-label="Subject"
      />
      <Textarea value={draft.body} onChange={(e) => setBody(e.target.value)} rows={14} aria-label="Draft" />
      <div className="row wrap">
        <MicButton
          lang={lang}
          mode="dictate"
          label="Dictate more"
          onText={(t) => setBody(`${draft.body.trimEnd()}\n${t}`)}
        />
        <Button variant="outline" type="button" onClick={check} disabled={checking}>
          {checking ? <Spinner label="Checking" /> : '↻ Check again'}
        </Button>
        <Button variant="outline" type="button" onClick={() => navigator.clipboard.writeText(draft.body)}>
          Copy
        </Button>
        <Button type="button" onClick={download}>
          ⬇ Download
        </Button>
      </div>
      <CheckResult check={task.check} />
      <div className="row wrap translate-row">
        <span className="muted">Understand it in</span>
        <select value={viewLang} onChange={(e) => setViewLang(e.target.value)} aria-label="Translate to">
          {LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.native}
            </option>
          ))}
        </select>
        <Button variant="outline" type="button" onClick={translate} disabled={translating}>
          {translating ? <Spinner label="Translating" /> : 'Translate'}
        </Button>
      </div>
      {translated && (
        <div className="translated">
          <div className="row">
            <span className="muted">{langName(viewLang)} version, for reading only</span>
            <ReadAloud text={translated} lang={viewLang} />
          </div>
          <p>{translated}</p>
        </div>
      )}
      <ErrorNote message={err} />
    </div>
  )
}
