import { useState } from 'react'
import { audioName, postForm, speak } from '../lib/api'
import { useRecorder } from '../lib/useRecorder'

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.'
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner-wrap">
      <span className="spinner" aria-hidden />
      {label && <span>{label}</span>}
    </span>
  )
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null
  return (
    <p className="error" role="alert">
      {message}
    </p>
  )
}

/** Records up to 28 s and returns text. "stt" uses Saaras, "dictate" uses Dictate for clean, ready-to-send text. */
export function MicButton({
  lang,
  onText,
  mode = 'stt',
  label = 'Speak',
  compact = false,
}: {
  lang: string
  onText: (text: string) => void
  mode?: 'stt' | 'dictate'
  label?: string
  compact?: boolean
}) {
  const rec = useRecorder()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function click() {
    if (rec.recording) return rec.stop()
    setErr('')
    try {
      const blob = await rec.start()
      if (!blob) return
      setBusy(true)
      const path = mode === 'dictate' ? '/api/dictate' : '/api/stt'
      const r = await postForm<{ text?: string; transcript?: string }>(path, { audio: blob, lang }, audioName(blob))
      const text = (r.text ?? r.transcript ?? '').trim()
      if (text) onText(text)
      else setErr("Didn't catch that. Try again?")
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="mic-wrap">
      <button
        type="button"
        className={`mic ${rec.recording ? 'live' : ''} ${compact ? 'compact' : ''}`}
        onClick={click}
        disabled={busy}
        title={mode === 'dictate' ? 'Dictate (Sarvam Dictate)' : 'Speak (Sarvam Saaras)'}
      >
        {busy ? <Spinner /> : rec.recording ? <>■ {rec.seconds}s</> : <>🎙 {!compact && label}</>}
      </button>
      {err && <span className="error small">{err}</span>}
    </span>
  )
}

export function ReadAloud({ text, lang, label = 'Read aloud' }: { text: string; lang: string; label?: string }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <span className="mic-wrap">
      <button
        type="button"
        className="ghost"
        disabled={busy || !text}
        title="Sarvam Bulbul text to speech"
        onClick={async () => {
          setBusy(true)
          setErr('')
          try {
            await speak(text, lang)
          } catch (e) {
            setErr(errorText(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <Spinner /> : '🔊'} {label}
      </button>
      {err && <span className="error small">{err}</span>}
    </span>
  )
}

export function Modal({
  children,
  onClose,
  wide = false,
  label,
}: {
  children: React.ReactNode
  onClose: () => void
  wide?: boolean
  label: string
}) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={label}>
        <button type="button" className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
        {children}
      </div>
    </div>
  )
}
