import { RotateCcwIcon, SendIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { friendlyDate } from '../lib/dates'
import type { Task } from '../lib/store'
import type { Status } from '../lib/tasks'
import { AgentLog, Questions } from './AgentPane'
import { Mascot, type Mood } from './Mascot'
import { Modal } from './ui'

const MOOD: Record<Status, Mood> = { new: 'idle', working: 'thinking', asking: 'idle', ready: 'happy', yours: 'happy', stopped: 'worried', done: 'cheer' }

interface Props {
  task: Task
  status: Status
  working: string
  lang: string
  onClose: () => void
  onAnswer: (a: Record<string, string>) => void
  onRedo: () => void
  onSend: () => void
  onRemove: () => void
}

/** Everything behind one task: what the post says, what Pendy did, and the result. */
export function TaskSheet({ task, status, working, lang, onClose, onAnswer, onRedo, onSend, onRemove }: Props) {
  return (
    <Modal onClose={onClose} wide label={task.title}>
      <div className="flex items-center gap-3 pr-6">
        <Mascot mood={MOOD[status]} size={48} />
        <h2 className="mb-0 text-xl font-semibold">{task.title}</h2>
      </div>
      {task.job && <Post job={task.job} due={task.due} />}
      <AgentLog task={task} lang={lang} working={working} />
      {status === 'asking' && task.agent?.questions && (
        <div className="rounded-xl bg-accent/50 p-4">
          <Questions questions={task.agent.questions} lang={lang} onAnswer={onAnswer} />
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button variant="ghost" size="sm" onClick={onRemove}>
          <Trash2Icon /> Remove
        </Button>
        {status !== 'working' && !task.done && (
          <Button variant="ghost" size="sm" onClick={onRedo}>
            <RotateCcwIcon /> Redo
          </Button>
        )}
        <span className="flex-1" />
        {status === 'ready' && (
          <Button onClick={onSend}>
            <SendIcon /> Check and send
          </Button>
        )}
      </footer>
    </Modal>
  )
}

const FIT = {
  meets: ['You fit', 'bg-success-soft text-success'],
  does_not_meet: ["You don't fit", 'bg-warn-soft text-destructive'],
  unknown: ['Check this', 'bg-muted'],
} as const

function Post({ job, due }: { job: NonNullable<Task['job']>; due?: string }) {
  const dates = [...(due ? [{ label: 'Last date to apply', date: due }] : []), ...(job.key_dates ?? []).filter((d) => d.date !== due)]
  return (
    <section className="space-y-3 rounded-xl border p-4 text-sm" aria-label="What the post says">
      {dates.length > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          {dates.map((d) => (
            <span key={d.label + d.date}>
              <span className="text-muted-foreground">{d.label}:</span> <b>{friendlyDate(d.date)}</b>
            </span>
          ))}
        </p>
      )}
      {job.eligibility.length > 0 && (
        <ul className="space-y-1.5">
          {job.eligibility.map((e) => (
            <li key={e.rule} className="flex items-start gap-2" title={e.evidence}>
              <Badge variant="secondary" className={`shrink-0 rounded-full ${FIT[e.status][1]}`}>
                {FIT[e.status][0]}
              </Badge>
              {e.rule}
            </li>
          ))}
        </ul>
      )}
      {job.missing_skills.length > 0 && (
        <p>
          <span className="text-muted-foreground">Asked for, not on your resume:</span> {job.missing_skills.join(', ')}
        </p>
      )}
    </section>
  )
}
