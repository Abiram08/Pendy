import { useEffect, useRef, useState } from 'react'
import { postJSON, todayISO } from '../lib/api'
import { pickProblem, problemLink } from '../lib/problems'
import type { Profile } from '../lib/profile'
import { newTask, type Task } from '../lib/store'
import { readyToSend } from '../lib/apply'
import { ErrorNote, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

export interface TodayPlan {
  date: string
  ids: { application: string | null; coding: string; concept: string }
  why: { application: string; coding: string; concept: string }
}

const KEY = 'pendy.today.v1'

function loadPlan(): TodayPlan | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TodayPlan | null
    return p && p.date === todayISO() ? p : null
  } catch {
    return null
  }
}

interface Props {
  profile: Profile
  tasks: Task[]
  lang: string
  onAdd: (t: Task) => void
  onOpen: (t: Task) => void
  onToggle: (t: Task) => void
  onAgent: (t: Task) => void
  onSend: (t: Task) => void
  onConcept: (t: Task) => void
}

/** Pendy picks three tasks for today: one application, one coding problem, one small concept. */
export function TodayCard({ profile, tasks, lang, onAdd, onOpen, onToggle, onAgent, onSend, onConcept }: Props) {
  const [plan, setPlan] = useState<TodayPlan | null>(loadPlan)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const asked = useRef(false)

  async function make() {
    setBusy(true)
    setErr('')
    try {
      const solved = new Set(tasks.filter((t) => t.kind === 'coding' && t.done && t.link).map((t) => t.link!))
      const problem = pickProblem(profile.weakTopics, solved)
      const apps = tasks
        .filter((t) => t.kind === 'application' && !t.done)
        .map((t) => ({ id: t.id, title: t.title, due: t.due ?? '' }))
      const doneConcepts = tasks.filter((t) => t.kind === 'concept' && t.done && t.concept).map((t) => t.concept!.title)
      const r = await postJSON<{
        application_id: string | null
        concept_title: string
        concept_topic: string
        why_application: string
        why_coding: string
        why_concept: string
      }>('/api/today', {
        role: profile.role,
        weak_topics: profile.weakTopics,
        applications: apps,
        coding_title: `${problem.title} (${problem.topic}, ${problem.level})`,
        done_concepts: doneConcepts,
        lang,
      })
      const today = todayISO()
      const coding = newTask({
        title: `Solve: ${problem.title}`,
        due: today,
        tags: ['coding', problem.topic.toLowerCase()],
        kind: 'coding',
        link: problemLink(problem),
      })
      const concept = newTask({
        title: `Learn: ${r.concept_title}`,
        due: today,
        tags: ['concept'],
        kind: 'concept',
        concept: { title: r.concept_title, topic: r.concept_topic },
      })
      onAdd(coding)
      onAdd(concept)
      const next: TodayPlan = {
        date: today,
        ids: { application: r.application_id, coding: coding.id, concept: concept.id },
        why: { application: r.why_application, coding: r.why_coding, concept: r.why_concept },
      }
      localStorage.setItem(KEY, JSON.stringify(next))
      setPlan(next)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  // Plan automatically on the first visit of the day.
  useEffect(() => {
    if (plan || asked.current) return
    asked.current = true
    void make()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const find = (id: string | null) => (id ? tasks.find((t) => t.id === id) : undefined)
  // A job post added after today's plan was picked still fills the empty Apply slot: the open one due first.
  const lateApp = plan?.ids.application
    ? undefined
    : tasks
        .filter((t) => t.kind === 'application' && !t.done)
        .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))[0]
  const rows = plan
    ? ([
        [
          'Apply',
          find(plan.ids.application) ?? lateApp,
          plan.ids.application ? plan.why.application : lateApp?.due ? `Added after today's plan. Due ${lateApp.due}.` : '',
        ],
        ['Code', find(plan.ids.coding), plan.why.coding],
        ['Learn', find(plan.ids.concept), plan.why.concept],
      ] as const)
    : []
  const doneCount = rows.filter(([, t]) => t?.done).length

  return (
    <section className="today-card">
      <div className="row">
        <h3>Today's 3</h3>
        {plan && (
          <span className="muted small">
            {doneCount} of 3 done
          </span>
        )}
        <span className="grow" />
        {plan && !busy && (
          <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => void make()}>
            Pick again
          </Button>
        )}
      </div>
      {busy && <Spinner label="Pendy is picking today's three from your deadlines and weak topics" />}
      <ErrorNote message={err} />
      {err && (
        <Button variant="outline" type="button" onClick={() => void make()}>
          Try again
        </Button>
      )}
      {plan && (
        <div className="bar">
          <span style={{ width: `${(doneCount / 3) * 100}%` }} />
        </div>
      )}
      {plan && (
        <ul className="today-list">
          {rows.map(([label, t, why]) => (
            <li key={label} className={t?.done ? 'done' : ''}>
              <span className="today-label">{label}</span>
              {t ? (
                <>
                  <Checkbox
                    checked={t.done}
                    onCheckedChange={() => onToggle(t)}
                    aria-label="Toggle done"
                    className="size-5 rounded-md data-[state=checked]:border-success data-[state=checked]:bg-success"
                  />
                  <span className="grow">
                    <button type="button" className="link-plain" onClick={() => onOpen(t)}>
                      {t.title}
                    </button>
                    {why && <small className="muted">{why}</small>}
                  </span>
                  {!t.done && t.kind === 'application' && readyToSend(t) && (
                    <Button type="button" onClick={() => onSend(t)}>
                      Send it · 5 min
                    </Button>
                  )}
                  {!t.done && t.kind === 'application' && !readyToSend(t) && (
                    <Button type="button" onClick={() => onAgent(t)}>
                      {t.agent ? 'Open draft' : 'Draft it'}
                    </Button>
                  )}
                  {!t.done && t.kind === 'coding' && t.link && (
                    <Button variant="outline" asChild>
                      <a href={t.link} target="_blank" rel="noreferrer">
                        Open problem
                      </a>
                    </Button>
                  )}
                  {!t.done && t.kind === 'concept' && (
                    <Button variant="outline" type="button" onClick={() => onConcept(t)}>
                      Learn in 5 min
                    </Button>
                  )}
                </>
              ) : (
                <span className="muted grow">No open application yet. Add a job post you've been meaning to apply to.</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
