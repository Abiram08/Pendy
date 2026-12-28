import {
  BellRingIcon,
  CalculatorIcon,
  CheckCircle2Icon,
  CircleIcon,
  ListChecksIcon,
  ChevronDownIcon,
  FileTextIcon,
  LanguagesIcon,
  ListPlusIcon,
  MailIcon,
  MessageCircleQuestionIcon,
  RotateCcwIcon,
  SendIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Conversation, ConversationContent, ConversationScrollButton } from '@/components/ai-elements/conversation'
import { Message, MessageContent } from '@/components/ai-elements/message'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { Suggestion, Suggestions } from '@/components/ai-elements/suggestion'
import { Tool, ToolContent } from '@/components/ai-elements/tool'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { playBase64 } from '../lib/api'
import { messageLink, newAgent, planProgress, streamAgent, type AgentEvent, type AgentState } from '../lib/agent'
import { agentContext, applyEffects } from '../lib/runner'
import { friendlyDate, friendlyDateTime } from '../lib/dates'
import { langName } from '../lib/langs'
import type { Task } from '../lib/store'
import { DraftEditor } from './DraftEditor'
import { JobCard } from './JobDialog'
import { Mascot } from './Mascot'
import { ErrorNote, MicButton, Modal, ReadAloud, errorText } from './ui'

interface Props {
  task: Task
  lang: string
  profile: string
  onUpdate: (patch: Partial<Task>) => void
  onAddTasks: (items: Partial<Task>[]) => void
  /** Remove the open tasks an earlier run of this agent added, before a redo. */
  onClearAdded: () => void
  /** Open the send sprint for this task. */
  onSend: () => void
  onStart: () => void
  onRemember: (facts: Record<string, string>) => void
  onFinished: (summary: string) => void
  onDone: () => void
  onClose: () => void
}

/** What Pendy is doing right now, from the tool it just started. */
const WORKING: Record<string, string> = {
  make_plan: 'Making a plan…',
  write_document: 'Writing the draft and having a second model check it…',
  prepare_message: 'Preparing the message for you to send…',
  add_subtasks: 'Adding follow-up tasks…',
  set_reminder: 'Setting a reminder…',
  translate: 'Translating…',
  calculate: 'Calculating…',
}

export function AgentRun({ task, lang, profile, onUpdate, onAddTasks, onClearAdded, onSend, onStart, onRemember, onFinished, onDone, onClose }: Props) {
  // A run saved as still working was cut off (the page closed mid-run): offer to try again.
  const [run, setRun] = useState<AgentState>(() =>
    task.agent ? (task.agent.status === 'running' ? { ...task.agent, status: 'error' } : task.agent) : newAgent(task.agentGoal ?? task.title),
  )
  const [working, setWorking] = useState('')
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const runRef = useRef(run)
  const started = useRef(false)

  useEffect(() => {
    runRef.current = run
    onUpdate({ agent: run })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run])

  const push = (e: AgentEvent, patch: Partial<AgentState> = {}) =>
    setRun((r) => ({ ...r, ...patch, events: [...r.events, e] }))

  const handle = useCallback(
    (e: AgentEvent) => {
      if (e.type === 'thinking') return setWorking('Pendy is thinking…')
      if (e.type === 'tool') return setWorking(WORKING[e.name] ?? 'Working…')
      setWorking('')
      applyEffects(e, task, { onUpdate, onAddTasks, onFinished })
      switch (e.type) {
        case 'state':
          setRun((r) => ({ ...r, messages: e.messages, docsChecked: e.docs_checked }))
          return
        case 'ask':
          return push(e, { status: 'asking', pendingId: e.id, questions: e.questions })
        case 'done':
          if (e.audio) playBase64(e.audio)
          return push({ ...e, audio: undefined }, { status: 'done' })
        case 'error':
          return push(e, { status: 'error' })
        default:
          return push(e)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [task.title],
  )

  const go = useCallback(
    async (extra: { pending_id?: string; answers?: Record<string, string> } = {}) => {
      const r = runRef.current
      setRun((x) => ({ ...x, status: 'running', pendingId: undefined, questions: undefined }))
      setWorking('Pendy is thinking…')
      try {
        await streamAgent(
          {
            goal: r.goal,
            context: agentContext(task),
            profile,
            due: task.due ?? '',
            lang,
            messages: r.messages,
            facts: r.facts,
            docs_checked: r.docsChecked,
            ...extra,
          },
          handle,
        )
      } catch (err) {
        handle({ type: 'error', message: errorText(err) })
      } finally {
        setWorking('')
        setRun((x) => (x.status === 'running' ? { ...x, status: 'done' } : x))
      }
    },
    [task, lang, profile, handle],
  )

  useEffect(() => {
    if (started.current || run.status !== 'idle') return
    started.current = true
    onStart()
    void go()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function submitAnswers() {
    const qs = run.questions ?? []
    const filled = Object.fromEntries(Object.entries(answers).filter(([, v]) => v.trim()))
    const pairs: [string, string][] = qs.map((q) => [q.question, filled[q.id] ?? '(skipped)'])
    setRun((r) => ({ ...r, facts: { ...r.facts, ...filled }, events: [...r.events, { type: 'answered', pairs }] }))
    runRef.current = { ...runRef.current, facts: { ...runRef.current.facts, ...filled } }
    const id = run.pendingId
    if (Object.keys(filled).length) onRemember(filled)
    setAnswers({})
    void go({ pending_id: id, answers: filled })
  }

  const busy = run.status === 'running'
  const lastPlan = run.events.findLastIndex((e) => e.type === 'plan')
  const canSend = run.events.some((e) => e.type === 'message') || (task.kind === 'application' && !!task.draft)
  const lastAsk = run.status === 'asking' ? run.questions : undefined
  const status =
    run.status === 'done' ? 'Done' : run.status === 'asking' ? 'Waiting for you' : run.status === 'error' ? 'Stopped' : 'Working'

  return (
    <Modal onClose={onClose} wide label="Pendy agent">
      <div className="mb-3 flex items-center gap-3 pr-6">
        <Mascot mood={run.status === 'done' ? 'happy' : run.status === 'error' ? 'worried' : busy ? 'thinking' : 'idle'} size={56} />
        <div className="min-w-0 flex-1">
          <Badge variant={run.status === 'asking' ? 'default' : 'secondary'} className="mb-1 rounded-full">
            {status}
          </Badge>
          <h2 className="truncate text-xl font-semibold tracking-tight">{task.title}</h2>
          {task.due && <p className="text-sm text-muted-foreground">Due {friendlyDate(task.due)}</p>}
        </div>
      </div>
      <JobCard task={task} />

      <Conversation className="max-h-[52vh] min-h-32 rounded-xl border bg-card">
        <ConversationContent className="gap-3 p-3">
          {task.source && (
            <Step icon={FileTextIcon} title={`Read ${task.job ? 'the job post' : 'the attached document'} from ${task.source.issuer || task.source.name}`}>
              {task.job ? 'Checked the deadline, who can apply and the skills it asks for against your resume.' : task.source.summary}
            </Step>
          )}
          {run.events.map((e, i) =>
            e.type === 'plan' ? (
              i === lastPlan && <PlanCard key={i} events={run.events} finished={run.status === 'done'} />
            ) : (
              <Event key={i} e={e} lang={lang} />
            ),
          )}
          {working && <Shimmer className="px-1 text-sm">{working}</Shimmer>}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      {lastAsk && (
        <form
          className="mt-4 space-y-4 rounded-xl border border-brand/40 bg-accent/40 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            submitAnswers()
          }}
        >
          <p className="text-sm">
            <b>Pendy needs a few details.</b>{' '}
            <span className="text-muted-foreground">Tap an answer, type or speak in any language. Skip what you don't know.</span>
          </p>
          {lastAsk.map((q) => (
            <div key={q.id} className="space-y-2">
              <label htmlFor={`q-${q.id}`} className="block text-sm font-medium">
                {q.question}
              </label>
              {!!q.options?.length && (
                <Suggestions>
                  {q.options.map((o) => (
                    <Suggestion
                      key={o}
                      suggestion={o}
                      variant={answers[q.id] === o ? 'default' : 'outline'}
                      onClick={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
                    />
                  ))}
                </Suggestions>
              )}
              <div className="flex items-center gap-2">
                <Input
                  id={`q-${q.id}`}
                  className="bg-card"
                  value={answers[q.id] ?? ''}
                  placeholder={q.hint}
                  onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                />
                <MicButton lang={lang} compact onText={(t) => setAnswers((a) => ({ ...a, [q.id]: t }))} />
              </div>
            </div>
          ))}
          <Button type="submit">Continue</Button>
        </form>
      )}

      {run.status === 'error' && (
        <Button variant="outline" className="mt-3" onClick={() => void go()}>
          <RotateCcwIcon /> Try again
        </Button>
      )}

      {run.status === 'done' && task.draft && (
        <section className="mt-5 border-t pt-4">
          <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Your document · edit, check, translate or download
          </p>
          <DraftEditor task={task} lang={lang} onChange={onUpdate} />
        </section>
      )}

      {!busy && (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4">
          {run.status === 'done' && (
            <Button
              variant="ghost"
              onClick={() => {
                onClearAdded()
                const fresh = newAgent(task.agentGoal ?? task.title)
                runRef.current = fresh
                setRun(fresh)
                void go()
              }}
            >
              <RotateCcwIcon /> Redo from scratch
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {run.status === 'done' && canSend && (
            <Button size="lg" onClick={onSend}>
              <SendIcon /> Send it now · 5 min
            </Button>
          )}
          {run.status === 'done' && !canSend && (
            <Button onClick={onDone}>
              <CheckCircle2Icon /> I've done the last step
            </Button>
          )}
        </div>
      )}
    </Modal>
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
        <span className="min-w-0 flex-1 text-sm font-medium">{title}</span>
        {badge}
        {children && (
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        )}
      </CollapsibleTrigger>
      {children && <ToolContent className="space-y-3 border-t p-3 text-sm">{children}</ToolContent>}
    </Tool>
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
          badge={
            e.check &&
            (e.check.ok ? (
              <Badge className="rounded-full bg-success-soft text-success" variant="secondary">
                <ShieldCheckIcon /> Second check passed
              </Badge>
            ) : (
              <Badge className="rounded-full bg-warn-soft text-destructive" variant="secondary" title={e.check.summary}>
                <ShieldAlertIcon /> {e.check.issues.length} issue{e.check.issues.length === 1 ? '' : 's'} found
              </Badge>
            ))
          }
        >
          <pre className="max-h-72 overflow-auto rounded-md bg-muted/60 p-3 font-sans text-[13px] whitespace-pre-wrap">{e.content}</pre>
          {e.check && !e.check.ok && (
            <ul className="list-disc space-y-1 pl-5 text-xs">
              {e.check.issues.map((i, n) => (
                <li key={n}>
                  {i.what}: “{i.in_draft}” → “{i.expected}”
                </li>
              ))}
            </ul>
          )}
        </Step>
      )
    case 'message':
      return (
        <Step
          icon={MailIcon}
          open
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
    case 'subtasks':
      return (
        <Step icon={ListPlusIcon} title={`Added ${e.items.length} task${e.items.length === 1 ? '' : 's'} to your list`}>
          <ul className="space-y-1">
            {e.items.map((i) => (
              <li key={i.title}>
                {i.title} {i.due && <span className="text-muted-foreground">· {friendlyDate(i.due)}</span>}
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
              Set a spoken reminder for <b>{friendlyDateTime(e.when)}</b>
            </>
          }
        >
          {e.note && <p>{e.note}</p>}
        </Step>
      )
    case 'calc':
      return (
        <Step
          icon={CalculatorIcon}
          title={
            <>
              Calculated <code>{e.expression}</code> = <b>{e.result}</b>
            </>
          }
        />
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
