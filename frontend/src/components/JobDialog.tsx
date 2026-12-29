import { useState } from 'react'
import { postForm, todayISO } from '../lib/api'
import { unshout } from '../lib/apply'
import type { Profile } from '../lib/profile'
import { sampleNotice } from '../lib/samples'
import { newTask, type JobInfo, type Task } from '../lib/store'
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
  source_text: string
}

const SAMPLE_PDF = '/sample-job-post.pdf'

/** Adds an application: reads the notice (pasted text, link, screenshot or PDF), then hands it straight to the agent. */
export function JobDialog({
  lang,
  profile,
  initial = '',
  onClose,
  onReady,
}: {
  lang: string
  profile: Profile
  /** A post the person already attached. */
  initial?: string
  onClose: () => void
  onReady: (t: Task) => void
}) {
  const [text, setText] = useState(initial)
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
      const { title, due, summary, first_step, source_text, ...job } = r
      onReady(
        newTask({
          title: job.company ? title.replace(job.company, unshout(job.company)) : title,
          due: due || undefined,
          tags: ['application'],
          kind: 'application',
          who: 'pendy',
          job,
          firstStep: first_step,
          agentGoal: `Get me ready for this job post: the application it asks for, ready to send, a day-by-day prep plan up to the test, and a reminder before the deadline. Post: ${title}`,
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
      <p className="eyebrow">Job or placement post · Document AI + Sarvam 105B</p>
      <h2>Which application have you been putting off?</h2>
      <p className="muted">
        Paste the post, a link, or a screenshot of the WhatsApp message. Pendy reads the dates and
        rounds, checks them against your resume, then drafts the application and plans your prep. It only asks for
        what it doesn't know.
      </p>
      {busy ? (
        <div className="drop busy">
          <Spinner label={`${busy} then Pendy gets to work.`} />
        </div>
      ) : (
        <>
          {!text && (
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
              placeholder="Paste the job link (careers page, Internshala, Unstop…)"
              aria-label="Job link"
            />
            <Button type="submit" disabled={!/^https?:\/\/\S+\.\S+/.test(link.trim())}>
              Read this link
            </Button>
          </form>
          <p className="muted small">Pendy opens only the page you paste. If a site needs a login, paste the post's text below.</p>
          </>
          )}
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="max-h-[42dvh]" aria-label="The text of the post" placeholder="Or paste the text of the post here" />
          <div className="row wrap">
            <Button type="button" disabled={text.trim().length < 40} onClick={() => void read({ text })}>
              Do this application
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
            <Button variant="link" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => setText(sampleNotice())}>
              paste a sample notice
            </Button>{' '}
            or{' '}
            <Button variant="link" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => void samplePdf()}>
              use a sample job post PDF
            </Button>
          </p>
        </>
      )}
      <ErrorNote message={err} />
    </Modal>
  )
}
