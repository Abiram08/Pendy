import {
  BellRingIcon,
  CalendarDaysIcon,
  CheckCircle2Icon,
  CircleIcon,
  CalculatorIcon,
  ListChecksIcon,
  ListPlusIcon,
  ChevronDownIcon,
  FileTextIcon,
  LanguagesIcon,
  MailIcon,
  MessageCircleQuestionIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Message, MessageContent } from '@/components/ai-elements/message'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { Tool, ToolContent } from '@/components/ai-elements/tool'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { messageLink, planProgress, type AgentEvent, type AgentQuestion, type DraftCheck } from '../lib/agent'
import { friendlyDate, friendlyDateTime } from '../lib/dates'
import { langName } from '../lib/langs'
import type { Task } from '../lib/store'
import { ErrorNote, MicButton, ReadAloud } from './ui'

/** The agent's questions, answered by typing, tapping or speaking. */
export function Questions({ questions, lang, onAnswer }: { questions: AgentQuestion[]; lang: string; onAnswer: (answers: Record<string, string>) => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const set = (id: string, v: string) => setAnswers((a) => ({ ...a, [id]: v }))
  const uid = useId()
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        onAnswer(answers)
      }}
    >
      {questions.map((q) => (
        <div key={q.id} className="space-y-1.5">
          <label htmlFor={`${uid}-${q.id}`} className="block text-sm font-medium">
            {q.question}
          </label>
          {!!q.options?.length && (
            <div className="flex flex-wrap gap-1.5">
              {q.options.map((o) => (
                <Button key={o} type="button" size="sm" className="h-auto min-h-8 rounded-full py-1 whitespace-normal" variant={answers[q.id] === o ? 'default' : 'outline'} onClick={() => set(q.id, o)}>
                  {o}
                </Button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Input id={`${uid}-${q.id}`} className="bg-card" value={answers[q.id] ?? ''} placeholder={q.hint} onChange={(e) => set(q.id, e.target.value)} />
            <MicButton lang={lang} compact label={`Say the answer: ${q.question}`} onText={(t) => set(q.id, t)} />
          </div>
        </div>
      ))}
      <Button type="submit">{Object.values(answers).some((v) => v.trim()) ? 'Continue' : 'Skip and continue'}</Button>
    </form>
  )
}

/** Everything the agent did on one task, in order: its plan, its steps, its result. */
export function AgentLog({ task, lang, working }: { task: Task; lang: string; working: string }) {
  const events = task.agent?.events ?? []
  const lastPlan = events.findLastIndex((e) => e.type === 'plan')
  return (
    <div className="flex flex-col gap-3">
      {task.source && (
        <Step icon={FileTextIcon} title={`Read ${task.source.issuer ? `the post from ${task.source.issuer}` : task.source.name}`}>
          {task.source.summary && <p>{task.source.summary}</p>}
        </Step>
      )}
      {events.map((e, i) =>
        e.type === 'plan' ? (
          i === lastPlan && <PlanCard key={i} events={events} finished={task.agent?.status === 'done'} />
        ) : (
          <Event key={i} e={e} lang={lang} />
        ),
      )}
      {working && <Shimmer className="px-1 text-sm">{working}</Shimmer>}
    </div>
  )
}

/** The agent's plan as a checklist: its own steps tick off as it really does them; yours wait for you. */
function PlanCard({ events, finished }: { events: AgentEvent[]; finished: boolean }) {
  const steps = planProgress(events)
  const mine = steps.filter((s) => s.by !== 'you')
  return (
    <div className="rounded-lg border bg-background p-3">
      <p className="mb-2 flex items-center gap-2 text-sm font-medium">
        <ListChecksIcon className="size-4 text-brand" /> The plan
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          Pendy: {mine.filter((s) => s.done).length}/{mine.length} done
        </span>
      </p>
      <ol className="space-y-1.5 text-sm">
        {steps.map((s, i) => (
          <li key={i} className="flex items-start gap-2">
            {s.by === 'you' ? (
              <UserIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            ) : s.done ? (
              <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <CircleIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span className={s.done ? 'text-muted-foreground' : ''}>{s.step}</span>
            {s.by === 'you' && (
              <Badge
                variant="secondary"
                className={finished ? 'ml-auto shrink-0 rounded-full bg-accent text-accent-foreground' : 'ml-auto shrink-0 rounded-full'}
              >
                {finished ? 'Your turn' : 'You'}
              </Badge>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** One thing the agent did, as an AI Elements Tool card that opens to show the details. */
function Step({
  icon: Icon,
  title,
  badge,
  open,
  children,
}: {
  icon: LucideIcon
  title: ReactNode
  badge?: ReactNode
  open?: boolean
  children?: ReactNode
}) {
  return (
    <Tool defaultOpen={open} className="mb-0 bg-background">
      <CollapsibleTrigger className="flex w-full items-center gap-2 p-3 text-left" disabled={!children}>
        <Icon className="size-4 shrink-0 text-brand" />
        <span className="flex min-w-0 flex-1 flex-col items-start gap-x-2 gap-y-1 text-sm font-medium sm:flex-row sm:items-center">
          <span className="min-w-0 grow">{title}</span>
          {badge}
        </span>
        {children && (
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        )}
      </CollapsibleTrigger>
      {children && <ToolContent className="space-y-3 border-t p-3 text-sm">{children}</ToolContent>}
    </Tool>
  )
}

function Checked({ check }: { check?: DraftCheck }) {
  if (!check) return null
  return check.ok ? (
    <Badge className="rounded-full bg-success-soft text-success" variant="secondary">
      <ShieldCheckIcon /> Second check passed
    </Badge>
  ) : (
    <Badge className="rounded-full bg-warn-soft text-destructive" variant="secondary" title={check.summary}>
      <ShieldAlertIcon /> {check.issues.length} to look at
    </Badge>
  )
}

function Issues({ check }: { check?: DraftCheck }) {
  if (!check || check.ok) return null
  return (
    <ul className="list-disc space-y-1 pl-5 text-xs">
      {check.issues.map((i, n) => (
        <li key={n}>
          {i.what}: “{i.in_draft}” → “{i.expected}”
        </li>
      ))}
    </ul>
  )
}

function Event({ e, lang }: { e: AgentEvent; lang: string }) {
  switch (e.type) {
    case 'say':
      return (
        <Message from="assistant">
          <MessageContent>
            <p className="whitespace-pre-wrap">{e.text}</p>
          </MessageContent>
        </Message>
      )
    case 'ask':
      return (
        <Step
          icon={MessageCircleQuestionIcon}
          title={`Asked you ${e.questions.length} question${e.questions.length === 1 ? '' : 's'}`}
        />
      )
    case 'answered':
      return (
        <Message from="user">
          <MessageContent>
            {e.pairs.map(([q, a]) => (
              <p key={q}>
                <span className="block text-xs text-muted-foreground">{q}</span>
                {a}
              </p>
            ))}
          </MessageContent>
        </Message>
      )
    case 'document':
      return (
        <Step
          icon={FileTextIcon}
          title={
            <>
              Wrote the {e.kind}: <b>{e.title}</b>
            </>
          }
          badge={<Checked check={e.check} />}
        >
          <pre className="max-h-72 overflow-auto rounded-md bg-muted/60 p-3 font-sans text-[13px] whitespace-pre-wrap">{e.content}</pre>
          <Issues check={e.check} />
        </Step>
      )
    case 'message':
      return (
        <Step
          icon={MailIcon}
          open
          badge={<Checked check={e.check} />}
          title={
            <>
              Prepared {e.channel === 'whatsapp' ? 'a WhatsApp message' : e.channel === 'email' ? 'an email' : 'a text'}
              {e.to && (
                <>
                  {' '}
                  to <b>{e.to}</b>
                </>
              )}
            </>
          }
        >
          {e.subject && <p className="font-semibold">{e.subject}</p>}
          <p className="whitespace-pre-wrap">{e.body}</p>
          <Issues check={e.check} />
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href={messageLink(e)} target="_blank" rel="noreferrer">
                Open {e.channel === 'whatsapp' ? 'WhatsApp' : e.channel === 'email' ? 'email' : 'Messages'} to send
              </a>
            </Button>
            <Button variant="outline" onClick={() => navigator.clipboard.writeText(e.body)}>
              Copy
            </Button>
          </div>
        </Step>
      )
    case 'calc':
      return (
        <Step
          icon={CalculatorIcon}
          title={
            <>
              Worked out <code>{e.expression}</code> = <b>{e.result}</b>
            </>
          }
        />
      )
    case 'subtasks':
      return (
        <Step icon={ListPlusIcon} title={`Added ${e.items.length} thing${e.items.length === 1 ? '' : 's'} only you can do`}>
          <ul className="list-disc space-y-1 pl-5">
            {e.items.map((s) => (
              <li key={s.title}>
                {s.title} {s.due && <span className="text-muted-foreground">by {friendlyDate(s.due)}</span>}
              </li>
            ))}
          </ul>
        </Step>
      )
    case 'prep':
      return (
        <Step icon={CalendarDaysIcon} title={`Planned ${e.items.length} prep day${e.items.length === 1 ? '' : 's'}`}>
          <ul className="space-y-1">
            {e.items.map((i) => (
              <li key={i.date}>
                <span className="text-muted-foreground">{friendlyDate(i.date)}:</span> {i.title}
              </li>
            ))}
          </ul>
        </Step>
      )
    case 'reminder':
      return (
        <Step
          icon={BellRingIcon}
          title={
            <>
              Will remind you <b>{friendlyDateTime(e.when)}</b>
            </>
          }
        >
          {e.note && <p>{e.note}</p>}
        </Step>
      )
    case 'translation':
      return (
        <Step icon={LanguagesIcon} open title={`Translated to ${langName(e.target)}`}>
          <p className="whitespace-pre-wrap">{e.text}</p>
          <ReadAloud text={e.text} lang={e.target} />
        </Step>
      )
    case 'done':
      return (
        <Message from="assistant">
          <MessageContent className="gap-3">
            <p className="whitespace-pre-wrap">{e.summary}</p>
            {e.next_step && (
              <p className="rounded-lg bg-accent px-3 py-2 text-accent-foreground">
                <b>Your turn:</b> {e.next_step}
              </p>
            )}
            <div>
              <ReadAloud text={`${e.summary} ${e.next_step}`} lang={lang} label="Hear it" />
            </div>
          </MessageContent>
        </Message>
      )
    case 'error':
      return <ErrorNote message={e.message} />
    default:
      return null
  }
}
