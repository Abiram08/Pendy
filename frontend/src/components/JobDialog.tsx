import { useState } from 'react'
import { postForm, todayISO } from '../lib/api'
import type { Profile } from '../lib/profile'
import { SAMPLE_JOB } from '../lib/samples'
import { newTask, type JobInfo, type Task, type Urgency } from '../lib/store'
import { ErrorNote, Modal, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { UploadIcon } from 'lucide-react'

interface JobResult extends JobInfo {
  title: string
  due: string
  summary: string
  first_step: string
  urgency: Urgency
  source_text: string
}

const SAMPLE_PDF = '/sample-job-post.pdf'

/** Reads a job post (pasted text, screenshot or PDF), then hands it straight to the agent to draft the application. */
export function JobDialog({
  lang,
  profile,
  onClose,
  onReady,
}: {
  lang: string
  profile: Profile
  onClose: () => void
  onReady: (t: Task) => void
}) {
  const [text, setText] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  async function read(fields: { text?: string; file?: File; url?: string }) {
    setErr('')
    setBusy(fields.file ? `Reading ${fields.file.name}…` : fields.url ? 'Opening the job page…' : 'Reading the post…')
    try {
      const r = await postForm<JobResult>('/api/job', {
        ...(fields.file ? { file: fields.file } : fields.url ? { url: fields.url } : { text: fields.text ?? '' }),
        resume: profile.resume,
        role: profile.role,
        lang,
        today: todayISO(),
      })
      const { title, due, summary, first_step, urgency, source_text, ...job } = r
      onReady(
        newTask({
          title,
          due: due || undefined,
          tags: ['application'],
          kind: 'application',
          urgency,
          job,
          firstStep: first_step,
          agentGoal: `Draft my application for this post: the cover letter or cold email it asks for, and get the email ready to send. Job: ${title}`,
          source: {
            name: job.company || 'Job post',
            text: source_text,
            summary,
            issuer: job.company,
            requiredDetails: [],
            documents: [],
            keyDates: [],
            amounts: [],
          },
        }),
      )
    } catch (e) {
      setErr(errorText(e))
      setBusy('')
    }
  }

  async function samplePdf() {
    const blob = await (await fetch(SAMPLE_PDF)).blob()
    await read({ file: new File([blob], 'sample-job-post.pdf', { type: 'application/pdf' }) })
  }

  return (
    <Modal onClose={onClose} wide label="Add a job post">
      <p className="eyebrow">Job post to application · Document AI + Sarvam 105B</p>
      <h2>Drop in the post you've been meaning to apply to</h2>
      <p className="muted">
        Pendy finds the deadline, checks eligibility against your resume, spots missing skills, and starts drafting your
        application straight away. It only asks for what it doesn't know.
      </p>
      {busy ? (
        <div className="drop busy">
          <Spinner label={`${busy} then Pendy starts drafting.`} />
        </div>
      ) : (
        <>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              void read({ url: link.trim() })
            }}
          >
            <Input
              className="grow"
              type="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Paste a job link from Internshala, Unstop, LinkedIn, a company careers page…"
              aria-label="Job link"
            />
            <Button type="submit" disabled={!/^https?:\/\/\S+\.\S+/.test(link.trim())}>
              Read this job
            </Button>
          </form>
          <p className="muted small">Pendy opens only the page you paste. If a site needs a login, paste the post's text below.</p>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste the job or internship post here" />
          <div className="row wrap">
            <Button variant="outline" type="button" disabled={text.trim().length < 40} onClick={() => void read({ text })}>
              Read it and draft my application
            </Button>
            <Button variant="outline" asChild>
              <label className="cursor-pointer">
                <input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && void read({ file: e.target.files[0] })} />
                <UploadIcon /> Upload screenshot or PDF
              </label>
            </Button>
          </div>
          <p className="muted small">
            Try it with a made-up post:{' '}
            <Button variant="link" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => setText(SAMPLE_JOB)}>
              paste sample text
            </Button>{' '}
            or{' '}
            <Button variant="link" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => void samplePdf()}>
              use sample PDF
            </Button>
          </p>
        </>
      )}
      <ErrorNote message={err} />
    </Modal>
  )
}

export function JobCard({ task }: { task: Task }) {
  const job = task.job
  if (!job) return null
  const mark = { meets: '✓', does_not_meet: '✗', unknown: '?' } as const
  return (
    <div className="job-card">
      <div className="row wrap">
        <b>
          {job.role} · {job.company}
        </b>
        <span className={task.due ? 'pill warn' : 'pill'}>{job.due_text ? `Deadline: ${job.due_text}` : 'No deadline in the post'}</span>
      </div>
      {job.eligibility.length > 0 && (
        <ul className="elig">
          {job.eligibility.map((e) => (
            <li key={e.rule} className={e.status} title={e.evidence}>
              <span className="mark">{mark[e.status]}</span> {e.rule}
              {e.status === 'unknown' && <span className="muted"> · not in your resume</span>}
            </li>
          ))}
        </ul>
      )}
      {job.missing_skills.length > 0 && (
        <p className="small">
          <span className="muted">Missing from your resume:</span>{' '}
          {job.missing_skills.map((s) => (
            <span key={s} className="chip">
              {s}
            </span>
          ))}
        </p>
      )}
      {job.apply_to && (
        <p className="small muted">
          Apply to: <b>{job.apply_to}</b>
        </p>
      )}
    </div>
  )
}
