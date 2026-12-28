import { BellRingIcon, CalendarIcon, SparklesIcon, UserIcon } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { postJSON } from '../lib/api'
import { friendlyDate, friendlyDateTime } from '../lib/dates'
import { Mascot } from './Mascot'
import { ErrorNote, MicButton, Modal, Spinner, errorText } from './ui'

export interface DumpItem {
  title: string
  due: string
  tags: string[]
  who: 'pendy' | 'you'
  goal: string
  first_step: string
  remind_at: string
}

/** Made-up example: names, amounts and dates are fictional. */
const SAMPLE =
  "Ugh, so much. I have to send a leave letter to my HOD Dr. Meena Raghavan for 2 and 3 January because of my cousin's wedding. " +
  'Pay the hostel fee by Friday. Split the Goa trip bill of 18,600 rupees between the four of us and send it on the group. ' +
  'Reply to my landlord in Hindi that the tap is still leaking. And revise DBMS for the test on Monday.'

function nowHM(): string {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function BrainDump({ lang, onClose, onCommit }: { lang: string; onClose: () => void; onCommit: (items: DumpItem[]) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ items: DumpItem[]; summary: string } | null>(null)
  const [skip, setSkip] = useState<Set<number>>(new Set())

  async function sort() {
    setBusy(true)
    setError('')
    try {
      const r = await postJSON<{ items: DumpItem[]; summary: string }>('/api/dump', { text, lang, now: nowHM() })
      if (!r.items.length) throw new Error("I couldn't find a task in that. Try saying what you need to do.")
      setResult(r)
      setSkip(new Set())
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const picked = result?.items.filter((_, i) => !skip.has(i)) ?? []
  const mineCount = picked.filter((i) => i.who === 'pendy').length

  function toggle(i: number) {
    setSkip((s) => {
      const n = new Set(s)
      if (n.has(i)) n.delete(i)
      else n.add(i)
      return n
    })
  }

  function row(item: DumpItem, i: number) {
    return (
      <li key={i} className="flex items-start gap-3 rounded-lg border bg-card p-3">
        <Checkbox checked={!skip.has(i)} onCheckedChange={() => toggle(i)} aria-label={`Keep ${item.title}`} className="mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium">{item.title}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {item.due && (
              <span className="inline-flex items-center gap-1">
                <CalendarIcon className="size-3" /> {friendlyDate(item.due)}
              </span>
            )}
            {item.remind_at && (
              <span className="inline-flex items-center gap-1">
                <BellRingIcon className="size-3" /> reminder {friendlyDateTime(item.remind_at)}
              </span>
            )}
          </p>
          {item.first_step && <p className="text-sm">First step: {item.first_step}</p>}
        </div>
      </li>
    )
  }

  const pendyRows = result?.items.map((it, i) => [it, i] as const).filter(([it]) => it.who === 'pendy') ?? []
  const youRows = result?.items.map((it, i) => [it, i] as const).filter(([it]) => it.who === 'you') ?? []

  return (
    <Modal onClose={onClose} wide label="Brain dump">
      <div className="mb-4 flex items-center gap-3 pr-6">
        <Mascot mood={busy ? 'thinking' : result ? 'cheer' : 'idle'} size={56} />
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Brain dump</h2>
          <p className="text-sm text-muted-foreground">
            Say everything you're putting off, in any language. Pendy sorts it, does the ones it can, and plans the rest.
          </p>
        </div>
      </div>

      {!result && (
        <div className="space-y-3">
          <Textarea
            autoFocus
            rows={5}
            className="bg-card text-base"
            value={text}
            maxLength={3000}
            placeholder="Leave letter to my HOD for Friday, pay the hostel fee, split the trip bill, reply to the landlord…"
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <MicButton lang={lang} label="Say it" onText={(t) => setText((x) => (x ? `${x} ${t}` : t))} />
            <Button variant="ghost" size="sm" onClick={() => setText(SAMPLE)}>
              Use a made-up example
            </Button>
            <span className="flex-1" />
            {busy ? (
              <Spinner label="Sorting it out" />
            ) : (
              <Button disabled={text.trim().length < 3} onClick={() => void sort()}>
                <SparklesIcon /> Sort it out
              </Button>
            )}
          </div>
          {error && <ErrorNote message={error} />}
        </div>
      )}

      {result && (
        <div className="space-y-4">
          {result.summary && <p className="rounded-lg bg-accent px-3 py-2 text-accent-foreground">{result.summary}</p>}
          {pendyRows.length > 0 && (
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <SparklesIcon className="size-4 text-brand" /> Pendy will do these now
                <Badge variant="secondary" className="rounded-full">
                  you just check and send
                </Badge>
              </h3>
              <ul className="space-y-2">{pendyRows.map(([it, i]) => row(it, i))}</ul>
            </section>
          )}
          {youRows.length > 0 && (
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <UserIcon className="size-4 text-muted-foreground" /> These need you
                <Badge variant="secondary" className="rounded-full">
                  tiny first step and a reminder
                </Badge>
              </h3>
              <ul className="space-y-2">{youRows.map(([it, i]) => row(it, i))}</ul>
            </section>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <Button variant="ghost" onClick={() => setResult(null)}>
              Change what I said
            </Button>
            <span className="flex-1" />
            <Button size="lg" disabled={!picked.length} onClick={() => onCommit(picked)}>
              <SparklesIcon /> {mineCount ? `Add ${picked.length} and start the ${mineCount} Pendy can do` : `Add ${picked.length} to my list`}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
