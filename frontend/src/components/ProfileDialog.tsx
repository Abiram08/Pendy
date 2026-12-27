import { useState } from 'react'
import { postForm } from '../lib/api'
import { TOPIC_IDEAS, type Profile } from '../lib/profile'
import { SAMPLE_RESUME, SAMPLE_ROLE, SAMPLE_WEAK } from '../lib/samples'
import { ErrorNote, Modal, Spinner, errorText } from './ui'

export function ProfileDialog({
  profile,
  onSave,
  onClose,
}: {
  profile: Profile | null
  onSave: (p: Profile) => void
  onClose: () => void
}) {
  const [resume, setResume] = useState(profile?.resume ?? '')
  const [role, setRole] = useState(profile?.role ?? '')
  const [weak, setWeak] = useState<string[]>(profile?.weakTopics ?? [])
  const [custom, setCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function upload(file: File) {
    setBusy(true)
    setErr('')
    try {
      const r = await postForm<{ text: string }>('/api/resume', { file })
      setResume(r.text)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (t: string) => setWeak((w) => (w.includes(t) ? w.filter((x) => x !== t) : [...w, t]))

  return (
    <Modal onClose={onClose} wide label="Your profile">
      <p className="eyebrow">Set up once · stays in this browser</p>
      <h2>Tell Pendy about you</h2>
      <p className="muted">Pendy uses this to read job posts against your resume and to pick your daily practice. It never adds facts that aren't here.</p>

      <label className="field">
        <span>Target role</span>
        <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Software Development Engineer Intern" />
      </label>

      <div className="field">
        <span>Your resume</span>
        <textarea value={resume} onChange={(e) => setResume(e.target.value)} rows={9} placeholder="Paste your resume text, or upload the PDF" />
        <div className="row wrap">
          <label className="ghost file-btn">
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            {busy ? <Spinner label="Reading your resume" /> : 'Upload resume PDF'}
          </label>
          <button
            type="button"
            className="link"
            onClick={() => {
              setResume(SAMPLE_RESUME)
              setRole(SAMPLE_ROLE)
              setWeak(SAMPLE_WEAK)
            }}
          >
            Use the sample student (made up)
          </button>
        </div>
      </div>

      <div className="field">
        <span>Weak topics you keep avoiding</span>
        <div className="chips">
          {[...new Set([...TOPIC_IDEAS, ...weak])].map((t) => (
            <button type="button" key={t} className={`chip-btn ${weak.includes(t) ? 'on' : ''}`} onClick={() => toggle(t)}>
              {t}
            </button>
          ))}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (custom.trim()) toggle(custom.trim())
            setCustom('')
          }}
        >
          <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Add your own topic" />
          <button type="submit" className="ghost" disabled={!custom.trim()}>
            Add
          </button>
        </form>
      </div>
      <ErrorNote message={err} />
      <div className="row">
        <span className="grow" />
        <button
          type="button"
          className="primary"
          disabled={!resume.trim() || !role.trim()}
          onClick={() => onSave({ resume: resume.trim(), role: role.trim(), weakTopics: weak })}
        >
          Save profile
        </button>
      </div>
    </Modal>
  )
}
