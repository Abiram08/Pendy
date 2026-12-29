import { CheckIcon, ListChecksIcon, Loader2Icon, PlusIcon, StarIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { postJSON, todayISO } from '../lib/api'
import type { Repeat, Task } from '../lib/store'
import { isPendys } from '../lib/tasks'
import { REPEATS } from '../lib/todo'
import { ErrorNote, errorText } from './ui'

const plus = (days: number) => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return todayISO(d)
}

const QUICK: [string, () => string][] = [
  ['Today', () => plus(0)],
  ['Tomorrow', () => plus(1)],
  ['Next Monday', () => plus((8 - new Date().getDay()) % 7 || 7)],
]

/** The ordinary to-do part of a task: its name, dates, notes and steps. Every change saves itself. */
export function TaskEditor({ task: t, lang, onUpdate }: { task: Task; lang: string; onUpdate: (p: Partial<Task>) => void }) {
  const fresh = !t.agent
  return (
    <div className="space-y-5 [&>*]:min-w-0">
      <div className="flex items-start gap-2 pr-6">
        <Textarea
          rows={1}
          defaultValue={t.title}
          aria-label="Task name"
          maxLength={200}
          className="min-h-0 min-w-0 flex-1 resize-none border-transparent bg-transparent px-2 py-1 font-heading text-xl leading-tight shadow-none hover:border-border md:text-2xl"
          onChange={(e) => e.target.value.trim() && onUpdate({ title: e.target.value.replace(/\s+/g, ' ').trim() })}
          onBlur={(e) => {
            if (!e.target.value.trim()) e.target.value = t.title
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            e.currentTarget.blur()
          }}
        />
        <Button variant="ghost" size="icon" aria-pressed={!!t.star} aria-label={t.star ? 'Not important after all' : 'Mark as important'} title="Important tasks stay on top" onClick={() => onUpdate({ star: !t.star })}>
          <StarIcon className={cn(t.star && 'fill-brand text-brand')} />
        </Button>
      </div>

      {!t.done && (
        <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
          <Field label="Due">
            <input type="date" className="w-full min-w-0" value={t.due ?? ''} aria-label="Due date" onChange={(e) => onUpdate({ due: e.target.value || undefined })} />
          </Field>
          <Field label="Remind me">
            <input type="datetime-local" className="w-full min-w-0" value={t.remindAt ?? ''} aria-label="Reminder" onChange={(e) => onUpdate({ remindAt: e.target.value || undefined, reminded: undefined })} />
          </Field>
          <Field label="Repeat">
            <Select value={t.repeat ?? 'no'} onValueChange={(v) => onUpdate({ repeat: v === 'no' ? undefined : (v as Repeat), ...(v !== 'no' && !t.due ? { due: todayISO() } : {}) })}>
              <SelectTrigger size="sm" className="w-full" aria-label="Repeat">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="no">Just once</SelectItem>
                {REPEATS.map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <p className="flex flex-wrap gap-1.5 sm:col-span-3">
            {QUICK.map(([label, day]) => (
              <Button key={label} size="sm" variant={t.due === day() ? 'default' : 'outline'} className="rounded-full" onClick={() => onUpdate({ due: day() })}>
                {label}
              </Button>
            ))}
            {t.due && (
              <Button size="sm" variant="ghost" className="rounded-full" onClick={() => onUpdate({ due: undefined, repeat: undefined })}>
                No date
              </Button>
            )}
          </p>
        </div>
      )}

      {fresh && !t.done && !t.concept && <Who task={t} onUpdate={onUpdate} />}
      <Checklist task={t} lang={lang} onUpdate={onUpdate} />

      <Field label="Notes">
        <Textarea
          defaultValue={t.notes ?? ''}
          rows={2}
          maxLength={3000}
          aria-label="Notes"
          placeholder={fresh && isPendys(t) ? 'Anything Pendy should know. It reads this.' : 'Anything worth remembering'}
          onChange={(e) => onUpdate({ notes: e.target.value.trim() || undefined })}
        />
      </Field>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm text-muted-foreground">{label}</p>
      {children}
    </div>
  )
}

/** Pendy's guess at whose job it is can be wrong, so it can be changed. */
function Who({ task: t, onUpdate }: { task: Task; onUpdate: (p: Partial<Task>) => void }) {
  const pendys = isPendys(t)
  return (
    <Field label="Who does it">
      <div className="flex gap-1.5" role="radiogroup" aria-label="Who does it">
        {[
          [true, 'Pendy'],
          [false, 'Me'],
        ].map(([v, label]) => (
          <Button
            key={String(label)}
            size="sm"
            role="radio"
            aria-checked={pendys === v}
            variant={pendys === v ? 'default' : 'outline'}
            className="rounded-full px-4"
            onClick={() => pendys !== v && onUpdate(v ? { who: 'pendy', agentGoal: t.agentGoal ?? t.title } : { who: 'you' })}
          >
            {label}
          </Button>
        ))}
      </div>
      {pendys && (
        <Textarea
          key="goal"
          defaultValue={t.agentGoal ?? t.title}
          rows={2}
          maxLength={1000}
          aria-label="What Pendy will do"
          className="mt-2"
          onChange={(e) => onUpdate({ agentGoal: e.target.value.trim() || t.title })}
        />
      )}
    </Field>
  )
}

function Checklist({ task: t, lang, onUpdate }: { task: Task; lang: string; onUpdate: (p: Partial<Task>) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const items = t.checklist ?? []
  const make = (s: string) => ({ id: crypto.randomUUID(), text: s, done: false })
  const save = (next: typeof items) => onUpdate({ checklist: next.length ? next : undefined })

  function add() {
    if (!text.trim()) return
    save([...items, make(text.trim())])
    setText('')
  }

  async function split() {
    setErr('')
    setBusy(true)
    try {
      const r = await postJSON<{ steps: string[] }>('/api/steps', { title: t.title, context: [t.agentGoal, t.notes].filter(Boolean).join('\n'), lang })
      if (!r.steps.length) throw new Error("Pendy couldn't break that down. Try adding a note about it.")
      save([...items, ...r.steps.map(make)])
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Field label={items.length ? `Steps, ${items.filter((c) => c.done).length} of ${items.length} done` : 'Steps'}>
      {items.length > 0 && (
        <ul className="space-y-1" aria-label="Steps">
          {items.map((c) => (
            <li key={c.id} className="group flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-muted/60">
              <button
                type="button"
                aria-label={c.done ? `Not done: ${c.text}` : `Done: ${c.text}`}
                onClick={() => save(items.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)))}
                className={cn('grid size-5 shrink-0 place-content-center rounded-full border-2 text-transparent transition-colors', c.done ? 'border-success bg-success text-white' : 'hover:border-success')}
              >
                <CheckIcon className="size-3.5" strokeWidth={3} />
              </button>
              <span className={cn('min-w-0 flex-1', c.done && 'text-muted-foreground line-through')}>{c.text}</span>
              <button type="button" aria-label={`Remove step: ${c.text}`} className="rounded p-1 text-muted-foreground opacity-60 hover:text-foreground hover:opacity-100" onClick={() => save(items.filter((x) => x.id !== c.id))}>
                <XIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!t.done && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={text}
            maxLength={160}
            className="min-w-0 flex-1 basis-40"
            placeholder="Add a step"
            aria-label="Add a step"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              add()
            }}
          />
          {text.trim() ? (
            <Button size="sm" variant="outline" className="rounded-full" onClick={add}>
              <PlusIcon /> Add
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="rounded-full" disabled={busy} onClick={() => void split()} title="Sarvam 105B writes the steps">
              {busy ? <Loader2Icon className="animate-spin" /> : <ListChecksIcon />} Break it down for me
            </Button>
          )}
        </div>
      )}
      <ErrorNote message={err} />
    </Field>
  )
}
