import { ArrowRightIcon, CheckIcon, ClockIcon, CopyIcon, ExternalLinkIcon, MailIcon, PaperclipIcon, PencilIcon, ShieldAlertIcon, ShieldCheckIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { messageLink } from '../lib/agent'
import { applyLink, blanks, company, fill, outgoing } from '../lib/apply'
import { todayISO } from '../lib/api'
import { friendlyDateTime } from '../lib/dates'
import type { Task } from '../lib/store'
import { Mascot, type Mood } from './Mascot'
import { Modal, ReadAloud } from './ui'

type Step = 'blanks' | 'read' | 'send' | 'confirm'
type Stuck = null | 'menu' | 'good' | 'no'

const SPRINT_SECONDS = 5 * 60

const LABEL: Record<Step, string> = { blanks: 'Fill the blanks', read: 'Read it once', send: 'Send it', confirm: 'Did it go?' }

function at(daysAhead: number, hhmm: string): string {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  return `${todayISO(d)}T${hhmm}`
}

function laterSlots(): { label: string; when: string }[] {
  const inHour = new Date(Date.now() + 3600000)
  const hhmm = (d: Date) => d.toTimeString().slice(0, 5)
  const slots = [{ label: 'In 1 hour', when: `${todayISO(inHour)}T${hhmm(inHour)}` }]
  if (hhmm(new Date()) < '19:30') slots.push({ label: 'Tonight, 8 pm', when: at(0, '20:00') })
  slots.push({ label: 'Tomorrow, 9 am', when: at(1, '09:00') })
  return slots
}

/**
 * The last mile of an application, where most of them die: Pendy has prepared everything,
 * and this walks the student through sending it in about five minutes. Nothing is sent from here;
 * the student opens their own email or the company's page.
 */
export function SendSprint({
  task,
  onUpdate,
  onSent,
  onLater,
  onClose,
}: {
  task: Task
  onUpdate: (patch: Partial<Task>) => void
  onSent: () => void
  onLater: (when: string) => void
  onClose: () => void
}) {
  const msg = outgoing(task)
  const link = applyLink(task)
  const [subject, setSubject] = useState(msg?.subject ?? task.draft?.subject ?? '')
  const [body, setBody] = useState(msg?.body ?? task.draft?.body ?? '')
  const letter = task.draft?.body ?? ''
  const holes = useMemo(() => blanks(subject, body, msg ? letter : ''), [subject, body, letter, msg])
  const [vals, setVals] = useState<Record<string, string>>({})
  const steps: Step[] = holes.length ? ['blanks', 'read', 'send', 'confirm'] : ['read', 'send', 'confirm']
  const [step, setStep] = useState<Step>(steps[0])
  const [stuck, setStuck] = useState<Stuck>(null)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState('')
  const [left, setLeft] = useState(SPRINT_SECONDS)

  useEffect(() => {
    const t = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [])

  const filled = { subject: fill(subject, vals), body: fill(body, vals), letter: fill(letter, vals) }
  const unfilled = holes.filter((h) => !vals[h]?.trim())
  const idx = steps.indexOf(step)

  function save() {
    const patch: Partial<Task> = {}
    if (task.draft) patch.draft = { subject: task.draft.subject, body: msg ? filled.letter : filled.body }
    if (msg && task.agent)
      patch.agent = {
        ...task.agent,
        events: task.agent.events.map((e) => (e === msg ? { ...msg, subject: filled.subject, body: filled.body } : e)),
      }
    onUpdate(patch)
  }

  function next() {
    if (step === 'blanks' || editing) save()
    setEditing(false)
    setStep(steps[Math.min(idx + 1, steps.length - 1)])
  }

  function copy(what: string, text: string) {
    void navigator.clipboard.writeText(text)
    setCopied(what)
    window.setTimeout(() => setCopied(''), 1800)
  }

  const mood: Mood = stuck ? 'worried' : step === 'confirm' ? 'cheer' : step === 'send' ? 'happy' : 'idle'
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`

  return (
    <Modal onClose={onClose} wide label="Send it now">
      <div className="mb-4 flex items-center gap-4 pr-6">
        <Mascot mood={mood} size={64} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-wider text-brand uppercase">Send it now</p>
          <h2 className="truncate text-xl font-semibold tracking-tight">{company(task)}</h2>
          <p className="text-sm text-muted-foreground">
            Pendy did the hard part. This takes about five minutes, and you can stop any time.
          </p>
        </div>
        <Badge variant="secondary" className="rounded-full font-mono tabular-nums">
          <ClockIcon /> {left ? mm : 'take your time'}
        </Badge>
      </div>

      <ol className="mb-4 flex gap-1.5" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s} className="flex-1">
            <span className={cn('block h-1.5 rounded-full bg-muted', i < idx && 'bg-success', i === idx && 'bg-brand')} />
            <span className={cn('mt-1 block text-xs text-muted-foreground', i === idx && 'font-semibold text-foreground')}>{LABEL[s]}</span>
          </li>
        ))}
      </ol>

      {stuck ? (
        <StuckPanel
          stuck={stuck}
          task={task}
          onPick={setStuck}
          onEdit={() => {
            setStuck(null)
            setEditing(true)
            setStep('read')
          }}
          onLater={onLater}
          onBack={() => setStuck(null)}
        />
      ) : (
        <div className="min-h-48 rounded-xl border bg-card p-4">
          {step === 'blanks' && (
            <div className="space-y-3">
              <p className="text-sm">
                <b>Fill {holes.length === 1 ? 'one blank' : `${holes.length} blanks`} first.</b>{' '}
                <span className="text-muted-foreground">Pendy left these because it never makes up facts about you.</span>
              </p>
              {holes.map((h) => (
                <label key={h} className="block space-y-1">
                  <span className="text-sm font-medium">{h.slice(1, -1)}</span>
                  <Input value={vals[h] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [h]: e.target.value }))} placeholder={h} />
                </label>
              ))}
            </div>
          )}

          {step === 'read' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 text-sm">
                  <b>Read it once, out loud if you can.</b> <span className="text-muted-foreground">Hearing it catches what reading misses.</span>
                </p>
                {task.check &&
                  (task.check.ok ? (
                    <Badge variant="secondary" className="rounded-full bg-success-soft text-success">
                      <ShieldCheckIcon /> Checked against your resume
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="rounded-full bg-warn-soft text-destructive" title={task.check.summary}>
                      <ShieldAlertIcon /> Check flagged {task.check.issues.length}
                    </Badge>
                  ))}
              </div>
              {msg?.to && (
                <p className="text-sm">
                  <span className="text-muted-foreground">To</span> <b>{msg.to}</b>
                </p>
              )}
              {editing ? (
                <>
                  <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" />
                  <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={12} aria-label="Message" />
                </>
              ) : (
                <>
                  {filled.subject && <p className="font-semibold">{filled.subject}</p>}
                  <p className="max-h-72 overflow-auto text-[14px] leading-relaxed whitespace-pre-wrap">{filled.body}</p>
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <ReadAloud text={`${filled.subject}. ${filled.body}`.slice(0, 2400)} lang="en-IN" label="Hear it" />
                {!editing && (
                  <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                    <PencilIcon /> Change a line
                  </Button>
                )}
              </div>
            </div>
          )}

          {step === 'send' && (
            <div className="space-y-4">
              {msg?.channel === 'email' && (
                <p className="flex items-start gap-2 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
                  <PaperclipIcon className="mt-0.5 size-4 shrink-0" />
                  Attach your resume PDF in the email before you press send. Email links can't attach files for you.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {msg && (
                  <Button size="lg" asChild>
                    <a href={messageLink({ ...msg, subject: filled.subject, body: filled.body })} target="_blank" rel="noreferrer">
                      <MailIcon /> Open {msg.channel === 'email' ? 'your email' : msg.channel === 'whatsapp' ? 'WhatsApp' : 'Messages'}, ready to send
                    </a>
                  </Button>
                )}
                {link && (
                  <Button size="lg" variant={msg ? 'outline' : 'default'} asChild>
                    <a href={link} target="_blank" rel="noreferrer">
                      <ExternalLinkIcon /> Open the application page
                    </a>
                  </Button>
                )}
                <Button variant="outline" size="lg" onClick={() => copy('message', `${filled.subject}\n\n${filled.body}`)}>
                  {copied === 'message' ? <CheckIcon /> : <CopyIcon />} {copied === 'message' ? 'Copied' : 'Copy the text'}
                </Button>
                {msg && letter && (
                  <Button variant="ghost" size="lg" onClick={() => copy('letter', filled.letter)}>
                    {copied === 'letter' ? <CheckIcon /> : <CopyIcon />} Copy the cover letter
                  </Button>
                )}
              </div>
              {!msg && !link && task.job?.how_to_apply && (
                <p className="text-sm">
                  <span className="text-muted-foreground">How the post says to apply:</span> {task.job.how_to_apply}
                </p>
              )}
              <p className="text-sm text-muted-foreground">Pendy never sends anything. You press send, then come back and tell it.</p>
            </div>
          )}

          {step === 'confirm' && (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              <p className="text-lg font-semibold">Did it go?</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  size="lg"
                  className="bg-success text-white hover:bg-success/90"
                  onClick={() => {
                    save()
                    onSent()
                  }}
                >
                  <CheckIcon /> Yes, I sent it
                </Button>
                <Button size="lg" variant="outline" onClick={() => setStuck('menu')}>
                  Not yet
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">Once it's sent, Pendy plans a follow-up for a week later, so you don't have to remember.</p>
            </div>
          )}
        </div>
      )}

      {!stuck && (
        <div className="mt-4 flex items-center gap-2">
          <Button variant="ghost" onClick={() => setStuck('menu')}>
            I'm stuck
          </Button>
          <span className="flex-1" />
          {idx > 0 && (
            <Button variant="outline" onClick={() => setStep(steps[idx - 1])}>
              Back
            </Button>
          )}
          {step !== 'confirm' && (
            <Button onClick={next} disabled={step === 'blanks' && unfilled.length > 0}>
              {step === 'send' ? "I've sent it" : editing ? 'Save and go on' : 'Next'} <ArrowRightIcon />
            </Button>
          )}
        </div>
      )}
    </Modal>
  )
}

function StuckPanel({
  stuck,
  task,
  onPick,
  onEdit,
  onLater,
  onBack,
}: {
  stuck: Exclude<Stuck, null>
  task: Task
  onPick: (s: Stuck) => void
  onEdit: () => void
  onLater: (when: string) => void
  onBack: () => void
}) {
  if (stuck === 'menu')
    return (
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <p className="font-semibold">What's in the way? Honest answers only, nobody's grading.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Choice title="It's not good enough" help="See what was checked, change a line" onClick={() => onPick('good')} />
          <Choice title="What if they say no?" help="Two sentences that help" onClick={() => onPick('no')} />
          <Choice title="Not right now" help="Pick the exact time instead" onClick={() => onPick(null)} later />
        </div>
        <LaterTimes onLater={onLater} />
        <Button variant="ghost" onClick={onBack}>
          Back to sending
        </Button>
      </div>
    )
  if (stuck === 'good')
    return (
      <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
        <p className="font-semibold">It's better than you think, and it's honest.</p>
        <p>
          {task.check?.ok
            ? 'A second model already checked every date, skill and fact in it against your resume and the post. It found nothing wrong.'
            : task.check
              ? `A second model checked it against your resume and the post. It flagged: ${task.check.summary}`
              : 'Every fact in it comes from your resume and the post. Pendy never adds skills you do not have.'}
        </p>
        <p className="text-muted-foreground">A sent application can get a reply. A perfect one in drafts can't. If one line bothers you, change just that line.</p>
        <div className="flex gap-2">
          <Button onClick={onEdit}>
            <PencilIcon /> Change one line
          </Button>
          <Button variant="outline" onClick={onBack}>
            It's fine, back to sending
          </Button>
        </div>
      </div>
    )
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <p className="font-semibold">Not sending is a guaranteed no.</p>
      <p>Sending is the only way to a yes. The worst that happens is silence, and Pendy already plans the follow-up for that.</p>
      <Button onClick={onBack}>Back to sending</Button>
    </div>
  )
}

function Choice({ title, help, onClick, later }: { title: string; help: string; onClick: () => void; later?: boolean }) {
  if (later)
    return (
      <div className="rounded-lg border border-dashed p-3 text-left">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{help} ↓</p>
      </div>
    )
  return (
    <button type="button" onClick={onClick} className="rounded-lg border p-3 text-left transition-colors hover:border-brand hover:bg-accent/50">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-muted-foreground">{help}</p>
    </button>
  )
}

function LaterTimes({ onLater }: { onLater: (when: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Remind me to send it:</span>
      {laterSlots().map((s) => (
        <Button key={s.label} size="sm" variant="secondary" onClick={() => onLater(s.when)} title={friendlyDateTime(s.when)}>
          <ClockIcon /> {s.label}
        </Button>
      ))}
    </div>
  )
}
