import { ArrowRightIcon, BellIcon, CalendarIcon, CheckIcon, ExternalLinkIcon, HandIcon, ListChecksIcon, NotebookPenIcon, PencilIcon, RepeatIcon, RotateCcwIcon, SendIcon, SparklesIcon, StarIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { planProgress } from '../lib/agent'
import { outgoing } from '../lib/apply'
import { daysUntil, friendlyDate, friendlyDateTime } from '../lib/dates'
import type { Task } from '../lib/store'
import type { Lane, Status } from '../lib/tasks'
import { repeatLabel } from '../lib/todo'
import { Questions } from './AgentPane'

export interface RowActions {
  start: (t: Task) => void
  answer: (t: Task, answers: Record<string, string>) => void
  open: (t: Task) => void
  send: (t: Task) => void
  toggle: (t: Task) => void
  /** "I can't start" on something only the person can do. */
  stuck: (t: Task) => void
  /** Opens the lesson, problem or mock interview behind a prep task. */
  practise: (t: Task) => void
  remind: (t: Task, when: string) => void
}

const BADGE: Partial<Record<Status, [string, string]>> = {
  asking: ['Needs an answer', 'bg-brand text-white'],
  ready: ['Ready to send', 'bg-success-soft text-success'],
  yours: ["Pendy's part is done", 'bg-success-soft text-success'],
  stopped: ['Stopped', 'bg-warn-soft text-destructive'],
}

const PRACTICE: Record<string, string> = { coding: 'Open the problem', mock: 'Practise out loud', concept: 'Learn it in 5 minutes' }

/** The part worth reading first: a letter's preview starts at its first real sentence, not the address block. */
function gist(text: string): string {
  const lines = text.split('\n').filter((l) => l.trim())
  const at = lines.findIndex((l) => l.length > 60)
  return (at > 2 ? lines.slice(at) : lines).join('\n')
}

/** One task. The box on its left is always the next thing to do: tick it for Pendy, or tick it off. */
export function TaskRow({
  at = 0,
  task: t,
  lane,
  status,
  working,
  lang,
  on,
}: {
  /** Place in its list, so a fresh batch arrives one after the other. */
  at?: number
  task: Task
  lane: Lane
  status: Status
  working: string
  lang: string
  on: RowActions
}) {
  const left = daysUntil(t.due) ?? 1
  const steps = planProgress(t.agent?.events ?? []).filter((s) => s.by !== 'you')
  const last = t.agent?.events.findLast((e) => e.type === 'done')
  const preview = outgoing(t)?.body ?? t.draft?.body ?? last?.summary ?? ''
  const finished = status === 'ready' || status === 'yours'
  const badge = BADGE[status]
  const practice = PRACTICE[t.kind ?? '']

  return (
    <motion.li
      // The same id in every group: ticking a task carries it across, so nobody loses sight of it.
      layout="position"
      layoutId={t.id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: t.done ? 0.6 : 1, y: 0 }}
      transition={{ delay: Math.min(at, 6) * 0.045, layout: { duration: 0.32, delay: 0 } }}
      className={cn(
        'rounded-2xl border bg-card p-4',
        status === 'asking' && 'border-brand/50 ring-4 ring-brand/10',
        t.done && 'bg-transparent',
      )}
    >
      <div className="flex items-start gap-3">
        <Tick task={t} lane={lane} on={on} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {t.star && <StarIcon className="size-4 shrink-0 fill-brand text-brand" role="img" aria-label="Important" />}
            <button type="button" onClick={() => on.open(t)} className={cn('text-left font-medium hover:underline', t.done && 'line-through')}>
              {t.title}
            </button>
            {badge && <Badge className={cn('rounded-full', badge[1])}>{badge[0]}</Badge>}
          </div>

          {!t.done && (t.due || t.remindAt || t.laterCount > 1 || t.notes || t.checklist) && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {t.due && (
                <span className={cn('inline-flex items-center gap-1', left === 0 && 'font-medium text-brand', left < 0 && 'font-medium text-destructive')}>
                  <CalendarIcon className="size-3" /> {friendlyDate(t.due)}
                </span>
              )}
              {t.remindAt && status !== 'working' && (
                <label className="relative inline-flex cursor-pointer items-center gap-1 rounded hover:text-foreground" title="Change when Pendy reminds you">
                  <BellIcon className="size-3" /> {friendlyDateTime(t.remindAt)}
                  <input
                    type="datetime-local"
                    className="absolute inset-0 cursor-pointer opacity-0"
                    value={t.remindAt}
                    aria-label={`Reminder time for ${t.title}`}
                    onClick={(e) => e.currentTarget.showPicker?.()}
                    onChange={(e) => e.target.value && on.remind(t, e.target.value)}
                  />
                </label>
              )}
              {t.repeat && (
                <span className="inline-flex items-center gap-1">
                  <RepeatIcon className="size-3" /> {repeatLabel(t.repeat)}
                </span>
              )}
              {t.checklist && (
                <span className="inline-flex items-center gap-1">
                  <ListChecksIcon className="size-3" /> {t.checklist.filter((c) => c.done).length} of {t.checklist.length} steps
                </span>
              )}
              {t.notes && (
                <span className="inline-flex items-center gap-1" title={t.notes}>
                  <NotebookPenIcon className="size-3" /> Note
                </span>
              )}
              {t.laterCount > 1 && <span>put off {t.laterCount} times</span>}
            </p>
          )}

          {status === 'working' && (
            <div className="space-y-2">
              <Shimmer className="text-sm">{working || 'Thinking…'}</Shimmer>
              {steps.length > 0 && (
                <div className="flex gap-1" role="img" aria-label={`${steps.filter((s) => s.done).length} of ${steps.length} steps done`}>
                  {steps.map((s, i) => (
                    <span key={i} title={s.step} className={cn('h-1.5 flex-1 rounded-full bg-muted transition-colors duration-500', s.done && 'bg-brand')} />
                  ))}
                </div>
              )}
            </div>
          )}

          {status === 'asking' && t.agent?.questions && (
            <div className="pt-2">
              <Questions questions={t.agent.questions} lang={lang} onAnswer={(a) => on.answer(t, a)} />
            </div>
          )}

          {finished && preview && (
            <button type="button" onClick={() => on.open(t)} className="block w-full rounded-xl bg-muted/60 px-3 py-2 text-left text-sm hover:bg-muted">
              <span className="line-clamp-3 whitespace-pre-line">{gist(preview)}</span>
            </button>
          )}
          {status === 'yours' && last?.next_step && (
            <p className="text-sm">
              <b>Your turn:</b> {last.next_step}
            </p>
          )}
          {status === 'stopped' && (
            <p className="text-sm text-muted-foreground">{t.agent?.events.findLast((e) => e.type === 'error')?.message ?? 'The run was cut off.'}</p>
          )}
          {lane === 'you' && t.firstStep && (
            <p className="text-sm">
              <span className="text-muted-foreground">Start with:</span> {t.firstStep}
            </p>
          )}

          {!t.done && status !== 'working' && status !== 'asking' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {lane === 'pendy' && (
                <Button size="sm" className="rounded-full" onClick={() => on.start(t)}>
                  <SparklesIcon /> Let Pendy do it
                </Button>
              )}
              {status === 'ready' && (
                <Button size="sm" className="rounded-full" onClick={() => on.send(t)}>
                  <SendIcon /> Check and send
                </Button>
              )}
              {finished && (
                <Button size="sm" variant="ghost" className="rounded-full" onClick={() => on.open(t)}>
                  See how <ArrowRightIcon />
                </Button>
              )}
              {status === 'stopped' && (
                <Button size="sm" className="rounded-full" onClick={() => on.start(t)}>
                  <RotateCcwIcon /> Carry on
                </Button>
              )}
              {lane === 'you' && (
                <Button size="sm" variant="outline" className="rounded-full" onClick={() => (practice ? on.practise(t) : on.stuck(t))}>
                  {practice ? t.kind === 'coding' && <ExternalLinkIcon /> : <HandIcon />}
                  {practice ?? "I can't start"}
                </Button>
              )}
            </div>
          )}
        </div>
        <Button variant="ghost" size="icon" className="-mt-1.5 -mr-1.5 shrink-0 text-muted-foreground" aria-label={`Edit: ${t.title}`} title="Edit" onClick={() => on.open(t)}>
          <PencilIcon className="size-4" />
        </Button>
      </div>
    </motion.li>
  )
}

/** A square purple box hands the task to Pendy; a round one ticks it off. */
function Tick({ task: t, lane, on }: { task: Task; lane: Lane; on: RowActions }) {
  if (lane === 'working')
    return (
      <span className="mt-0.5 grid size-6 shrink-0 place-content-center rounded-md bg-brand text-white">
        <SparklesIcon className="size-4 animate-pulse" />
      </span>
    )
  if (lane === 'pendy')
    return (
      <button
        type="button"
        onClick={() => on.start(t)}
        aria-label={`Let Pendy do it: ${t.title}`}
        className="mt-0.5 grid size-6 shrink-0 place-content-center rounded-md border-2 border-brand text-transparent transition-[transform,background-color,color] duration-150 ease-out active:scale-90 hover:bg-brand hover:text-white focus-visible:bg-brand focus-visible:text-white focus-visible:ring-4 focus-visible:ring-brand/25 focus-visible:outline-none"
      >
        <CheckIcon className="size-4" strokeWidth={3} />
      </button>
    )
  return (
    <button
      type="button"
      onClick={() => on.toggle(t)}
      aria-label={t.done ? `Not done after all: ${t.title}` : `I did it: ${t.title}`}
      className={cn(
        'mt-0.5 grid size-6 shrink-0 place-content-center rounded-full border-2 text-transparent transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-90 hover:border-success hover:text-success focus-visible:ring-4 focus-visible:ring-ring/25 focus-visible:outline-none',
        t.done && 'border-success bg-success text-white hover:text-white',
      )}
    >
      <CheckIcon className="size-4" strokeWidth={3} />
    </button>
  )
}
