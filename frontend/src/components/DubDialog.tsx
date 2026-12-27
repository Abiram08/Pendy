import { useEffect, useState } from 'react'
import { getJSON, postForm } from '../lib/api'
import { LANGS } from '../lib/langs'
import { ErrorNote, Modal, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'

interface DubStatus {
  status: string
  step?: string
  progress?: number
  error?: string
  download_url?: string | null
}

function duration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(v.src)
      resolve(v.duration)
    }
    v.onerror = () => resolve(0)
    v.src = URL.createObjectURL(file)
  })
}

export function DubDialog({ lang, onClose }: { lang: string; onClose: () => void }) {
  const [target, setTarget] = useState(lang === 'en-IN' ? 'ta-IN' : lang)
  const [file, setFile] = useState<File | null>(null)
  const [job, setJob] = useState<string | null>(null)
  const [status, setStatus] = useState<DubStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!job) return
    let live = true
    const poll = async () => {
      try {
        const s = await getJSON<DubStatus>(`/api/dub/${job}`)
        if (!live) return
        setStatus(s)
        if (!['completed', 'partial_failure', 'failed'].includes(s.status) || (s.status !== 'failed' && !s.download_url))
          timer = window.setTimeout(poll, 10000)
      } catch (e) {
        if (live) setErr(errorText(e))
      }
    }
    let timer = window.setTimeout(poll, 5000)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [job])

  async function pick(f: File) {
    setErr('')
    const secs = await duration(f)
    if (secs > 60) {
      setErr('Please pick a clip of 60 seconds or less. Dubbing is the priciest thing Pendy does.')
      return
    }
    setFile(f)
  }

  async function start() {
    if (!file) return
    setBusy(true)
    setErr('')
    try {
      const r = await postForm<{ job_id: string }>('/api/dub', { video: file, lang: target })
      setJob(r.job_id)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose} label="Dub a tutorial">
      <p className="eyebrow">Dub a tutorial · Sarvam Content Studio</p>
      <h2>Avoiding a how-to video because it's not in your language?</h2>
      <p className="muted">Upload a short clip (up to 60 seconds) and Pendy dubs it into your language.</p>
      {!job && (
        <>
          <label className="drop">
            <input type="file" accept="video/*,audio/*" onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])} />
            <span>{file ? <b>{file.name}</b> : <><b>Choose a video</b><br /><small className="muted">MP4, MOV or WebM, up to 25 MB</small></>}</span>
          </label>
          <div className="row wrap">
            <span className="muted">Dub into</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Dub into">
              {LANGS.filter((l) => l.code !== 'en-IN').map((l) => (
                <option key={l.code} value={l.code}>
                  {l.native}
                </option>
              ))}
            </select>
            <Button type="button" onClick={start} disabled={!file || busy}>
              {busy ? <Spinner label="Uploading" /> : 'Dub it'}
            </Button>
          </div>
        </>
      )}
      {job && status?.download_url && (
        <div className="preview">
          <video src={status.download_url} controls className="dubbed" />
          <a href={status.download_url} target="_blank" rel="noreferrer">
            Download the dubbed video
          </a>
        </div>
      )}
      {job && !status?.download_url && status?.status !== 'failed' && (
        <Spinner label={`Dubbing… ${status?.step ?? 'queued'}${status?.progress != null ? ` (${Math.round(status.progress)}%)` : ''}. This takes a few minutes.`} />
      )}
      {status?.status === 'failed' && <ErrorNote message={status.error || 'Dubbing failed.'} />}
      <ErrorNote message={err} />
    </Modal>
  )
}
