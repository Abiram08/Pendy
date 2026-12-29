import { CheckIcon, MicIcon, ShieldCheckIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Arches } from './Arches'
import { Mascot } from './Mascot'

const SAID = 'Ugh, so much. Leave letter to my HOD for the 2nd and 3rd, cousin’s wedding. Hostel fee by Friday. Split the Goa bill, 18,600, four of us. And revise DBMS for Monday.'

const STEPS: { title: string; text: string; seconds: number; view: ReactNode }[] = [
  { title: 'You say it once', text: 'All of it, badly, in any language.', seconds: 6, view: <Talk /> },
  { title: 'It sorts the mess', text: 'What it can do, and what only you can.', seconds: 5, view: <Sort /> },
  { title: 'It does its half', text: 'Sums, letters, messages. Checked twice.', seconds: 6.5, view: <Work /> },
  { title: 'It finds you later', text: 'Close the tab. It remembers anyway.', seconds: 6, view: <Nudge /> },
]

/** Four scenes of one made-up evening. They play by themselves on screen, and stop for good once someone picks one. */
export function Story() {
  const [at, setAt] = useState(0)
  const [play, setPlay] = useState(true)
  const [seen, setSeen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const o = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 })
    o.observe(el)
    return () => o.disconnect()
  }, [])

  const running = play && seen && !matchMedia('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    if (!running) return
    const t = window.setTimeout(() => setAt((n) => (n + 1) % STEPS.length), STEPS[at].seconds * 1000)
    return () => clearTimeout(t)
  }, [running, at])

  return (
    <section className="site-wide" aria-labelledby="story">
      <h2 id="story" className="site-title max-w-3xl">
        A to-do list hands the work back. Pendy keeps it.
      </h2>
      <div ref={box} className="mt-10 grid gap-6 lg:grid-cols-[19rem_1fr] lg:gap-10">
        <div className="order-last grid grid-cols-2 gap-x-4 gap-y-1 lg:order-first lg:block" role="tablist" aria-label="How Pendy works">
          {STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              role="tab"
              id={`scene-tab-${i}`}
              aria-selected={i === at}
              aria-controls="scene"
              onClick={() => {
                setPlay(false)
                setAt(i)
              }}
              className={cn('block w-full py-3 text-left transition-opacity duration-200 lg:py-4', i !== at && 'opacity-50 hover:opacity-80')}
            >
              <span className="block h-1 overflow-hidden rounded-full bg-border">
                <span
                  key={`${i === at}${running}`}
                  className={cn('block h-full origin-left rounded-full bg-brand', i !== at && 'scale-x-0', i === at && running && 'story-bar')}
                  style={{ animationDuration: `${s.seconds}s` }}
                />
              </span>
              <span className="mt-3 block font-heading text-xl leading-tight sm:text-2xl">{s.title}</span>
              <span className="mt-1 block text-sm text-muted-foreground sm:text-base">{s.text}</span>
            </button>
          ))}
        </div>
        <div id="scene" role="tabpanel" aria-labelledby={`scene-tab-${at}`} className="story-stage">
          <Arches width={260} className="absolute inset-x-0 bottom-0 text-white/35" />
          {seen && (
            <div key={at} className="scene">
              {STEPS[at].view}
            </div>
          )}
        </div>
      </div>
      <p className="mt-3 text-right text-xs text-muted-foreground">A made-up student. Real kinds of work.</p>
    </section>
  )
}

/** Delay for one part of a scene, in ms. */
const d = (ms: number) => ({ animationDelay: `${ms}ms` })

function Talk() {
  return (
    <div className="flex flex-col items-center gap-8 text-center">
      <span className="relative grid size-20 place-content-center rounded-full bg-brand text-white">
        <span className="ring-out" aria-hidden />
        <MicIcon className="size-8" />
      </span>
      <p className="max-w-lg font-heading text-2xl leading-snug sm:text-3xl">
        {SAID.split(' ').map((w, i) => (
          <span key={i} className="word" style={d(350 + i * 120)}>
            {w}{' '}
          </span>
        ))}
      </p>
    </div>
  )
}

function Chip({ mine, title, note, at }: { mine?: boolean; title: string; note: string; at: number }) {
  return (
    <div className="part flex items-start gap-3 rounded-2xl bg-card p-4 shadow-sm" style={d(at)}>
      <span className={cn('mt-0.5 size-5 shrink-0 border-2', mine ? 'rounded-full border-foreground/30' : 'rounded-md border-brand')} />
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
    </div>
  )
}

function Sort() {
  return (
    <div className="grid w-full max-w-2xl gap-x-5 gap-y-6 sm:grid-cols-2">
      <div className="space-y-3">
        <p className="part font-heading text-lg" style={d(0)}>
          Pendy can do these
        </p>
        <Chip title="Leave letter to the HOD" note="For 2 and 3 January" at={160} />
        <Chip title="Split the Goa bill" note="₹18,600, four people" at={300} />
      </div>
      <div className="space-y-3">
        <p className="part font-heading text-lg" style={d(500)}>
          Only you can do these
        </p>
        <Chip mine title="Pay the hostel fee" note="Friday. Nudge Thursday, 7 pm" at={640} />
        <Chip mine title="Revise DBMS" note="Start with: open your notes" at={780} />
      </div>
    </div>
  )
}

function Work() {
  return (
    <div className="grid w-full max-w-2xl items-start gap-4 sm:grid-cols-[2fr_3fr]">
      <div className="part rounded-2xl bg-card p-5 shadow-sm" style={d(0)}>
        <p className="font-medium">Goa bill</p>
        <p className="mt-3 font-heading text-lg text-muted-foreground tabular-nums">18,600 ÷ 4</p>
        <p className="part font-heading text-4xl tabular-nums" style={d(700)}>
          ₹4,650
        </p>
        <p className="part mt-3 rounded-2xl rounded-bl-sm bg-success-soft px-3 py-2 text-sm" style={d(1200)}>
          Goa total was 18,600, so 4,650 each. UPI me whenever, preferably before I start a spreadsheet.
        </p>
      </div>
      <div className="part rounded-2xl bg-card p-5 shadow-sm" style={d(260)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">Leave letter</p>
          <span className="part inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success" style={d(2600)}>
            <ShieldCheckIcon className="size-3.5" /> Second check passed
          </span>
        </div>
        <div className="mt-3 space-y-2 text-sm leading-relaxed">
          {['Respected Dr. Meena Raghavan,', 'I request you to kindly grant me leave on 2 and 3 January 2027, as I have to attend my cousin’s wedding.', 'Yours faithfully,\nArjun Kumar S, IT, third year'].map((line, i) => (
            <p key={i} className="part whitespace-pre-line" style={d(700 + i * 550)}>
              {line}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}

function Nudge() {
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-6">
      <p className="part font-heading text-6xl text-foreground/80 tabular-nums" style={d(0)}>
        19:00
      </p>
      <div className="drop-in w-full rounded-3xl bg-card p-4 shadow-lg" style={d(700)}>
        <div className="flex items-start gap-3">
          <Mascot size={40} mood="happy" still />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Pay the hostel fee</p>
            <p className="text-sm text-muted-foreground">It’s due tomorrow. Open the payment page now, and you’ll be done in five minutes.</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm font-medium">
          <span className="rounded-xl bg-muted py-2">In 1 hour</span>
          <span className="pressed relative rounded-xl bg-muted py-2">
            Done
            <span className="part absolute inset-0 grid place-content-center rounded-xl bg-success text-white" style={d(2900)}>
              <CheckIcon className="size-5" strokeWidth={3} />
            </span>
          </span>
        </div>
      </div>
      <p className="part text-muted-foreground" style={d(3300)}>
        One less thing.
      </p>
    </div>
  )
}
