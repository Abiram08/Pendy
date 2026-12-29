import { ArrowUpIcon, BriefcaseIcon, Loader2Icon, MicIcon, PaperclipIcon, SquareIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { audioName, postForm, postJSON } from '../lib/api'
import { newTask, type Repeat, type Task } from '../lib/store'
import { plainTasks } from '../lib/todo'
import { useRecorder } from '../lib/useRecorder'
import { Mascot } from './Mascot'
import { ErrorNote, errorText } from './ui'

interface DumpItem {
  title: string
  due: string
  tags: string[]
  who: 'pendy' | 'you'
  goal: string
  first_step: string
  remind_at: string
  repeat: Repeat | ''
}

export interface Captured {
  tasks: Task[]
  summary: string
}

/** The same question in the languages people are most likely to answer in. */
const ASK = [
  'What are you avoiding?',
  'आप क्या टाल रहे हैं?',
  'எதைத் தள்ளிப் போடுகிறீர்கள்?',
  'మీరు దేన్ని వాయిదా వేస్తున్నారు?',
  'ನೀವು ಯಾವುದನ್ನು ಮುಂದೂಡುತ್ತಿದ್ದೀರಿ?',
  'നിങ്ങൾ എന്താണ് മാറ്റിവയ്ക്കുന്നത്?',
  'আপনি কী ফেলে রাখছেন?',
]

/** Made-up examples: names, amounts and dates are fictional. */
const EXAMPLES = [
  {
    label: 'A messy week',
    text: "Ugh, so much. I have to send a leave letter to my HOD Dr. Meena Raghavan for 2 and 3 January because of my cousin's wedding. Pay the hostel fee by Friday. Split the Goa trip bill of 18,600 rupees between the four of us and send it on the group. And revise DBMS for the test on Monday.",
  },
  { label: 'हिंदी', text: 'मकान मालिक को बताना है कि नल तीन दिन से टपक रहा है और इस हफ्ते ठीक करवा दें। और बिजली का बिल शुक्रवार तक भरना है।' },
  {
    label: 'Tanglish',
    text: 'Bank ku oru complaint mail anuppanum, ATM la 5000 rupees debit aachu but cash varala, December 26 evening. Appuram gym membership cancel pannanum.',
  },
]

const looksLikeJob = (text: string) => /\b(cgpa|ctc|stipend|internship|hiring|eligib\w+|job description|years of experience|placement drive)\b/i.test(text)

/** The front door: say or type everything you're putting off, in any language, and it comes back as tasks. */
export function Capture({
  lang,
  small,
  text,
  setText,
  onTasks,
  onJob,
  onSample,
}: {
  lang: string
  text: string
  setText: (text: string) => void
  /** Once there are tasks, the box steps back and lets the list lead. */
  small: boolean
  onTasks: (c: Captured) => void
  onJob: (post: string) => void
  /** The placement demo, with a made-up student and company. */
  onSample: () => void
}) {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(0)
  const rec = useRecorder()
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (small) return
    const t = window.setInterval(() => setAsk((n) => (n + 1) % ASK.length), 3200)
    return () => clearInterval(t)
  }, [small])

  async function sort(said: string) {
    setErr('')
    setBusy('Sorting it out…')
    try {
      const r = await postJSON<{ items: DumpItem[]; summary: string; lang: string }>('/api/dump', {
        text: said,
        notice: file?.text ?? '',
        lang,
        now: new Date().toTimeString().slice(0, 5),
      })
      if (!r.items.length) throw new Error("I couldn't find a task in that. Try saying what you need to do.")
      const source = file ? { name: file.name, text: file.text, summary: '', issuer: '', requiredDetails: [], documents: [], keyDates: [], amounts: [] } : undefined
      onTasks({
        summary: r.summary,
        tasks: r.items.map((i) =>
          newTask({
            title: i.title,
            due: i.due || undefined,
            tags: i.tags,
            who: i.who,
            lang: r.lang,
            agentGoal: i.goal || undefined,
            firstStep: i.first_step || undefined,
            remindAt: i.remind_at || undefined,
            repeat: i.repeat || undefined,
            source,
          }),
        ),
      })
      setText('')
      setFile(null)
    } catch (e) {
      setErr(errorText(e))
      setText(said)
    } finally {
      setBusy('')
    }
  }

  /** A plain list still works: no AI, no credits, no waiting. */
  function justAdd() {
    onTasks({ summary: '', tasks: plainTasks(text) })
    setText('')
    setErr('')
  }

  /** Tap, talk, tap: the words go straight to sorting, with nothing else to press. */
  async function talk() {
    if (rec.recording) return rec.stop()
    setErr('')
    try {
      const blob = await rec.start()
      if (!blob) return
      setBusy('Listening back…')
      const r = await postForm<{ transcript: string }>('/api/stt', { audio: blob, lang: 'unknown' }, audioName(blob))
      if (!r.transcript.trim()) throw new Error("I didn't catch that. Try again, a little closer to the mic?")
      const said = `${text} ${r.transcript}`.trim()
      setText(said)
      await sort(said)
    } catch (e) {
      setErr(errorText(e))
      setBusy('')
    }
  }

  async function attach(f: File) {
    setErr('')
    setBusy(`Reading ${f.name}…`)
    try {
      const r = await postForm<{ text: string }>('/api/read', { file: f })
      setFile({ name: f.name, text: r.text })
      box.current?.focus()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy('')
    }
  }

  const ready = text.trim().length > 2 || !!file
  const wide = !small && !ready

  return (
    <section className={cn('flex flex-col items-center', small ? 'gap-3' : 'gap-6 pt-[4vh]')} aria-label="Add tasks">
      {!small && (
        <>
          <Mascot mood={busy ? 'thinking' : rec.recording ? 'happy' : 'idle'} size={116} />
          <div className="text-center">
            <p className="ruled mx-auto mb-5 w-max max-w-full">The to-do list that does the to-dos</p>
            <h1
              className="flex min-h-[2.3em] items-center justify-center text-[2.6rem] leading-[1.12] tracking-tight sm:text-5xl lg:min-h-[1.2em] lg:text-6xl lg:whitespace-nowrap"
              aria-label={ASK[0]}
            >
              <span key={ask} className="part" aria-hidden>
                {ASK[ask]}
              </span>
            </h1>
            <p className="mx-auto mt-3 max-w-md text-lg text-muted-foreground">
              Say all of it, in any language. Pendy does what it can, remembers the rest, and leaves you the last click.
            </p>
          </div>
        </>
      )}

      <form
        className={cn(
          'w-full rounded-3xl border bg-card p-3 shadow-[0_1px_2px_rgb(30_32_51/0.06),0_12px_40px_-12px_rgb(51_51_204/0.22)] transition-[box-shadow,border-color] duration-200 focus-within:border-brand/50 focus-within:shadow-lg',
          rec.recording && 'border-brand ring-4 ring-brand/15',
        )}
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && !busy) void sort(text.trim())
        }}
      >
        {file && (
          <div className="mb-1 flex flex-wrap items-center gap-2 px-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent py-1 pr-1 pl-3 text-sm text-accent-foreground">
              {file.name}
              <button type="button" className="rounded-full p-0.5 hover:bg-card" onClick={() => setFile(null)} aria-label={`Remove ${file.name}`}>
                <XIcon className="size-3.5" />
              </button>
            </span>
            {looksLikeJob(file.text) && (
              <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => onJob(file.text)}>
                <BriefcaseIcon /> This is a job post, do the application
              </Button>
            )}
          </div>
        )}
        <Textarea
          id="dump"
          ref={box}
          rows={small ? 1 : 3}
          value={text}
          maxLength={3000}
          disabled={!!busy || rec.recording}
          aria-label="What are you putting off?"
          placeholder={
            rec.recording ? "Go on, I'm listening…" : small ? "Anything else you're avoiding?" : 'Leave letter, hostel fee, that awkward reply, the bill nobody split…'
          }
          className="min-h-0 resize-none border-0 bg-transparent px-2 text-base shadow-none focus-visible:ring-0 disabled:opacity-100 md:text-base"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="mt-1 flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" className="rounded-full text-muted-foreground" title="Attach a photo or PDF of a notice (Sarvam Document AI)">
            <label className={cn('cursor-pointer', busy && 'pointer-events-none opacity-50')}>
              <input
                type="file"
                className="sr-only"
                accept=".pdf,.png,.jpg,.jpeg"
                disabled={!!busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void attach(f)
                }}
              />
              <PaperclipIcon />
              <span className="sr-only">Attach a notice</span>
            </label>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-full text-muted-foreground"
            disabled={!!busy}
            onClick={() => onJob('')}
            aria-label="Add a job post"
            title="Add a job post"
          >
            <BriefcaseIcon />
          </Button>
          <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground" role="status">
            {busy || (rec.recording ? `${28 - rec.seconds}s left. Tap when you're done.` : '')}
          </span>
          {text.trim().length > 1 && !file && !rec.recording && !busy && (
            <Button type="button" variant="ghost" size="sm" className="rounded-full text-muted-foreground" onClick={justAdd} title="Adds each line as a task, without AI">
              Just add it
            </Button>
          )}
          {ready && !rec.recording && !busy && (
            <Button type="submit" size="icon-lg" className="rounded-full" aria-label="Sort it out">
              <ArrowUpIcon />
            </Button>
          )}
          <Button
            type="button"
            size={wide ? 'lg' : 'icon-lg'}
            disabled={!!busy}
            onClick={() => void talk()}
            className={cn('bg-brand text-white', wide && 'px-5', rec.recording && 'animate-pulse')}
            aria-label={rec.recording ? 'Stop and sort it out' : 'Speak, in any language'}
            title="Speech to text by Sarvam Saaras"
          >
            {busy ? <Loader2Icon className="animate-spin" /> : rec.recording ? <SquareIcon /> : <MicIcon />}
            {wide && (rec.recording ? 'Done' : 'Speak')}
          </Button>
        </div>
      </form>
      <ErrorNote message={err} />

      {!small && !busy && !text && !rec.recording && (
        <p className="flex flex-wrap items-center justify-center gap-2 text-sm text-muted-foreground">
          Try a made-up one:
          {EXAMPLES.map((x) => (
            <Button key={x.label} type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setText(x.text)}>
              {x.label}
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={onSample}>
            A placement drive
          </Button>
        </p>
      )}
    </section>
  )
}
