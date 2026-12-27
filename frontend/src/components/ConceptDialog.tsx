import { useEffect, useState } from 'react'
import { postJSON } from '../lib/api'
import type { Task } from '../lib/store'
import { ErrorNote, Modal, ReadAloud, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'

interface Lesson {
  explainer: string
  example: string
  interview_question: string
  answer_hint: string
}

export function ConceptDialog({
  task,
  lang,
  role,
  onDone,
  onClose,
}: {
  task: Task
  lang: string
  role: string
  onDone: () => void
  onClose: () => void
}) {
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [err, setErr] = useState('')
  const [showHint, setShowHint] = useState(false)
  const concept = task.concept ?? { title: task.title, topic: '' }

  useEffect(() => {
    let live = true
    postJSON<Lesson>('/api/concept', { title: concept.title, topic: concept.topic, role, lang })
      .then((l) => live && setLesson(l))
      .catch((e) => live && setErr(errorText(e)))
    return () => {
      live = false
    }
  }, [concept.title, concept.topic, role, lang])

  return (
    <Modal onClose={onClose} label="Learn a concept">
      <p className="eyebrow">5-minute concept · {concept.topic || 'interview prep'}</p>
      <h2>{concept.title}</h2>
      {!lesson && !err && <Spinner label="Pendy is writing a short lesson" />}
      <ErrorNote message={err} />
      {lesson && (
        <div className="lesson">
          <p>{lesson.explainer}</p>
          <ReadAloud text={lesson.explainer} lang={lang} label="Listen" />
          <p className="eyebrow">Example</p>
          <p>{lesson.example}</p>
          <p className="eyebrow">An interviewer might ask</p>
          <p className="step small-step">{lesson.interview_question}</p>
          {showHint ? (
            <p className="muted">{lesson.answer_hint}</p>
          ) : (
            <Button variant="link" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => setShowHint(true)}>
              Show how to answer
            </Button>
          )}
          <div className="row">
            <span className="grow" />
            <Button type="button" onClick={onDone}>
              Got it, mark done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
