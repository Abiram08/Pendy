import { Loader2Icon, MicIcon, SquareIcon, Volume2Icon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { audioName, postForm, speak } from '../lib/api'
import { useRecorder } from '../lib/useRecorder'

export function errorText(e: unknown): string {
  // Browsers word these two for developers.
  if (e instanceof DOMException) return 'Pendy needs the microphone for this. Allow it in your browser, or type instead.'
  if (e instanceof TypeError) return "Pendy can't be reached. Check your internet and try again."
  return e instanceof Error ? e.message : 'Something went wrong.'
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon className="size-4 animate-spin text-brand" aria-hidden />
      {label && <span>{label}</span>}
    </span>
  )
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null
  return (
    <p className="text-sm text-destructive" role="alert">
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
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant={rec.recording ? 'destructive' : 'outline'}
        size={compact ? 'icon' : 'default'}
        className={cn('rounded-full', rec.recording && 'animate-pulse')}
        onClick={click}
        disabled={busy}
        aria-label={compact ? label : undefined}
        title={mode === 'dictate' ? 'Dictate (Sarvam Dictate)' : 'Speak (Sarvam Saaras)'}
      >
        {busy ? (
          <Loader2Icon className="animate-spin" />
        ) : rec.recording ? (
          <>
            <SquareIcon /> {rec.seconds}s
          </>
        ) : (
          <>
            <MicIcon /> {!compact && label}
          </>
        )}
      </Button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  )
}

export function ReadAloud({ text, lang, label = 'Read aloud' }: { text: string; lang: string; label?: string }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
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
        {busy ? <Loader2Icon className="animate-spin" /> : <Volume2Icon />} {label}
      </Button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  )
}

export function Modal({
  children,
  onClose,
  wide = false,
  calm = false,
  label,
}: {
  children: React.ReactNode
  onClose: () => void
  wide?: boolean
  /** Opens without jumping into the first field, so a phone doesn't raise its keyboard. */
  calm?: boolean
  label: string
}) {
  // Stays mounted just long enough to leave the way it came in.
  const [open, setOpen] = useState(true)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || !open) return
        setOpen(false)
        window.setTimeout(onClose, 180)
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          if (!calm) return
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
        className={cn('max-h-[92dvh] overflow-x-hidden overflow-y-auto p-4 pt-8 sm:p-7 [&>*]:min-w-0', wide ? 'sm:max-w-3xl' : 'sm:max-w-xl')}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  )
}
