import { RotateCcwIcon, SendIcon, SparklesIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { friendlyDate } from '../lib/dates'
import type { Task } from '../lib/store'
import { isPendys, type Status } from '../lib/tasks'
import { AgentLog, Questions } from './AgentPane'
import { TaskEditor } from './TaskEditor'
import { Modal } from './ui'

interface Props {
  task: Task
  status: Status
  working: string
  lang: string
  onClose: () => void
  onUpdate: (p: Partial<Task>) => void
  onStart: () => void
  onAnswer: (a: Record<string, string>) => void
  onRedo: () => void
  onSend: () => void
  onRemove: () => void
}

/** Everything behind one task: the parts anyone can edit, what the post says, what Pendy did, and the result. */
export function TaskSheet({ task, status, working, lang, onClose, onUpdate, onStart, onAnswer, onRedo, onSend, onRemove }: Props) {
  return (
    <Modal onClose={onClose} wide calm label={task.title}>
      <TaskEditor key={task.id} task={task} lang={lang} onUpdate={onUpdate} />
      {task.job && <Post job={task.job} due={task.due} />}
      {(task.agent || task.source) && (
        <section aria-label="What Pendy did" className="space-y-2">
          <p className="text-sm text-muted-foreground">What Pendy did</p>
          <AgentLog task={task} lang={lang} working={working} />
        </section>
      )}
      {status === 'asking' && task.agent?.questions && (
        <div className="rounded-xl bg-accent/50 p-4">
          <Questions questions={task.agent.questions} lang={lang} onAnswer={onAnswer} />
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button variant="ghost" size="sm" onClick={onRemove}>
          <Trash2Icon /> Remove
        </Button>
        {task.agent && status !== 'working' && !task.done && (
          <Button variant="ghost" size="sm" onClick={onRedo}>
            <RotateCcwIcon /> Redo
          </Button>
        )}
        <span className="flex-1" />
        {status === 'new' && isPendys(task) && (
          <Button onClick={onStart}>
            <SparklesIcon /> Let Pendy do it
          </Button>
        )}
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
