import { useCallback, useEffect, useRef, useState } from 'react'

/** Records a short clip from the mic. Sarvam's sync speech APIs take up to 30 seconds. */
export function useRecorder(maxMs = 28000) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const resolver = useRef<((b: Blob | null) => void) | null>(null)
  const timers = useRef<number[]>([])

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }, [])

  // Closing a dialog mid-sentence must turn the microphone off, and nobody is left to use the clip.
  useEffect(
    () => () => {
      resolver.current?.(null)
      resolver.current = null
      if (recorder.current?.state === 'recording') recorder.current.stop()
    },
    [],
  )

  const start = useCallback(async (): Promise<Blob | null> => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const chunks: Blob[] = []
    const rec = new MediaRecorder(stream)
    recorder.current = rec
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const done = new Promise<Blob | null>((resolve) => (resolver.current = resolve))
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      timers.current.forEach(clearInterval)
      timers.current = []
      setRecording(false)
      resolver.current?.(chunks.length ? new Blob(chunks, { type: rec.mimeType || 'audio/webm' }) : null)
    }
    rec.start()
    setRecording(true)
    setSeconds(0)
    const started = Date.now()
    timers.current.push(
      window.setInterval(() => {
        const elapsed = Date.now() - started
        setSeconds(Math.floor(elapsed / 1000))
        if (elapsed >= maxMs && rec.state === 'recording') rec.stop()
      }, 250),
    )
    return done
  }, [maxMs])

  return { recording, seconds, start, stop }
}
