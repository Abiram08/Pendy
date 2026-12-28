import { CheckIcon, SendIcon, SparklesIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { company, stage, type Stage } from '../lib/apply'
import { daysUntil, friendlyDate } from '../lib/dates'
import type { Task } from '../lib/store'

const STEPS = ['Pendy prepared it', 'You sent it', 'You followed up']
const REACHED: Record<Stage, number> = { prep: 0, answer: 0, send: 1, sent: 2, followed: 3 }

function ago(ms: number): string {
  const h = Math.floor((Date.now() - ms) / 3600000)
  if (h < 1) return 'just now'
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

/**
 * Every application and where it is stuck, with the one button that moves it on.
 * This is the anti-procrastination view: no list of chores, only the next action per job.
 */
export function ApplicationsCard({
  tasks,
  onAgent,
  onSend,
}: {
  tasks: Task[]
  onAgent: (t: Task) => void
  onSend: (t: Task) => void
}) {
  const weekAgo = Date.now() - 14 * 86400000
  const apps = tasks
    .filter((t) => t.kind === 'application' && (!t.done || (t.sentAt ?? 0) > weekAgo))
    .sort((a, b) => REACHED[stage(a, tasks)] - REACHED[stage(b, tasks)] || (a.due ?? '9').localeCompare(b.due ?? '9'))
  if (!apps.length) return null
  const waiting = apps.filter((t) => stage(t, tasks) === 'send').length

  return (
    <section className="mb-6 rounded-2xl border bg-card p-4 shadow-xs">
      <div className="mb-3 flex items-baseline gap-2">
        <h3 className="font-semibold">Your applications</h3>
        {waiting > 0 && (
          <span className="text-sm text-brand">
            {waiting} ready and waiting for you to send
          </span>
        )}
      </div>
      <ul className="divide-y">
        {apps.map((t) => {
          const s = stage(t, tasks)
          const reached = REACHED[s]
          const follow = tasks.find((x) => x.followUpOf === t.id)
          const d = daysUntil(t.due)
          return (
            <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate font-medium">{company(t)}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {t.job?.role || t.title}
                  {t.due && !t.sentAt && (
                    <span className={cn(d !== null && d <= 2 && 'font-semibold text-destructive')}> · due {friendlyDate(t.due)}</span>
                  )}
                  {s === 'send' && t.readyAt && <span> · ready {ago(t.readyAt)}</span>}
                  {s === 'sent' && t.sentAt && <span> · sent {ago(t.sentAt)}</span>}
                </p>
              </div>
              <ol className="flex items-center gap-1" aria-label={`Progress: ${STEPS.slice(0, reached).join(', ') || 'not started'}`}>
                {STEPS.map((label, i) => (
                  <li key={label} title={label} className="flex items-center gap-1">
                    <span
                      className={cn(
                        'grid size-5 place-items-center rounded-full border text-[10px]',
                        i < reached ? 'border-success bg-success text-white' : i === reached ? 'border-brand text-brand' : 'text-muted-foreground',
                      )}
                    >
                      {i < reached ? <CheckIcon className="size-3" /> : i + 1}
                    </span>
                    {i < STEPS.length - 1 && <span className={cn('h-px w-4 bg-border', i < reached - 1 && 'bg-success')} />}
                  </li>
                ))}
              </ol>
              <div className="w-44 text-right">
                {s === 'prep' && (
                  <Button size="sm" variant="outline" onClick={() => onAgent(t)}>
                    <SparklesIcon /> {t.agent ? 'Finish prep' : 'Let Pendy prep it'}
                  </Button>
                )}
                {s === 'answer' && (
                  <Button size="sm" variant="outline" onClick={() => onAgent(t)}>
                    Pendy has a question
                  </Button>
                )}
                {s === 'send' && (
                  <Button size="sm" onClick={() => onSend(t)}>
                    <SendIcon /> Send it · 5 min
                  </Button>
                )}
                {s === 'sent' && follow && !follow.done && (
                  <Badge variant="secondary" className="rounded-full">
                    Follow-up {friendlyDate(follow.due)}
                  </Badge>
                )}
                {s === 'sent' && follow && !follow.done && (daysUntil(follow.due) ?? 1) <= 0 && (
                  <Button size="sm" className="mt-1" onClick={() => onAgent(follow)}>
                    Draft the follow-up
                  </Button>
                )}
                {s === 'followed' && <span className="text-sm text-success">Done. Fingers crossed.</span>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
