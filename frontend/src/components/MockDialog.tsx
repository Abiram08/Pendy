import { useEffect, useState } from 'react'
import { audioName, playBase64, postForm, postJSON } from '../lib/api'
import type { Profile } from '../lib/profile'
import { useRecorder } from '../lib/useRecorder'
import { ErrorNote, Modal, ReadAloud, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'
import { MicIcon, SquareIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Question {
  question: string
  topic: string
  rubric: string
}

interface Result {
  heard: string
  level: number
  label: string
  went_well: string
  improve: string
  stronger_answer: string
}

const ASKED = 'pendy.mock.asked'

/** A short spoken mock question in the student's language: Sarvam 105B asks, Bulbul speaks, Saaras listens, Prism scores. */
export function MockDialog({
  profile,
  lang,
  onAnswered,
  onClose,
}: {
  profile: Profile
  lang: string
  /** They answered at least once and have read the feedback. */
  onAnswered: () => void
  onClose: () => void
}) {
  const [q, setQ] = useState<Question | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [round, setRound] = useState(0)
  const rec = useRecorder()

  useEffect(() => {
    let live = true
    setQ(null)
    setResult(null)
    setErr('')
    setBusy('Pendy is picking a question')
    const asked = JSON.parse(localStorage.getItem(ASKED) ?? '[]') as string[]
    postJSON<Question & { audio: string }>('/api/mock/question', {
      role: profile.role,
      weak_topics: profile.weakTopics,
      asked,
      lang,
    })
      .then(({ audio, ...question }) => {
        if (!live) return
        setQ(question)
        localStorage.setItem(ASKED, JSON.stringify([...asked, question.question].slice(-30)))
        playBase64(audio)
      })
      .catch((e) => live && setErr(errorText(e)))
      .finally(() => live && setBusy(''))
    return () => {
      live = false
    }
  }, [round, profile.role, profile.weakTopics, lang])

  async function answer() {
    if (!q) return
    if (rec.recording) return rec.stop()
    setErr('')
    try {
      const blob = await rec.start()
      if (!blob) return
      setBusy('Listening back and scoring your answer')
      const r = await postForm<Result & { audio: string }>(
        '/api/mock/answer',
        { audio: blob, question: q.question, rubric: q.rubric, lang },
        audioName(blob),
      )
      const { audio, ...res } = r
      setResult(res)
      playBase64(audio)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal onClose={onClose} label="Voice mock">
      <p className="eyebrow">Voice mock · {q?.topic ?? 'interview practice'}</p>
      {q && <h2 className="mock-q">{q.question}</h2>}
      {q && <ReadAloud text={q.question} lang={lang} label="Hear it again" />}
      {busy && <Spinner label={busy} />}
      <ErrorNote message={err} />

      {q && !result && !busy && (
        <div className="checkin">
          <p className="muted">Answer out loud, in any language, in about 30 seconds.</p>
          <Button
            size="lg"
            variant={rec.recording ? 'destructive' : 'default'}
            className={cn('rounded-full', rec.recording && 'animate-pulse')}
            onClick={answer}
          >
            {rec.recording ? <><SquareIcon /> Done ({rec.seconds}s)</> : <><MicIcon /> Answer</>}
          </Button>
        </div>
      )}

      {result && (
        <div className="mock-result">
          <div className="score-row">
            <b>{result.label}</b>
            <div className="dots" aria-label={`${result.level + 1} of 5`}>
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className={i <= result.level ? 'on' : ''} />
              ))}
            </div>
          </div>
          <p className="muted small">You said: “{result.heard}”</p>
          <p>
            <b>Went well:</b> {result.went_well}
          </p>
          <p>
            <b>Try next time:</b> {result.improve}
          </p>
          <details>
            <summary>A stronger answer</summary>
            <p>{result.stronger_answer}</p>
            <ReadAloud text={result.stronger_answer} lang={lang} label="Listen" />
          </details>
          <div className="row">
            <span className="grow" />
            <Button variant="outline" type="button" onClick={onAnswered}>
              Done for now
            </Button>
            <Button type="button" onClick={() => setRound((n) => n + 1)}>
              Another question
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
