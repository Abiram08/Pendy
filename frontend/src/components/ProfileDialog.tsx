import { useState } from 'react'
import { postForm } from '../lib/api'
import { DEFAULT_ROUTINES, TOPIC_IDEAS, memoryLabel, type Profile, type Routines } from '../lib/profile'
import { SAMPLE_RESUME, SAMPLE_ROLE, SAMPLE_WEAK } from '../lib/samples'
import { ErrorNote, Modal, Spinner, errorText } from './ui'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { UploadIcon } from 'lucide-react'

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
  const [memory, setMemory] = useState<Record<string, string>>(profile?.memory ?? {})
  const [routines, setRoutines] = useState<Routines>(profile?.routines ?? DEFAULT_ROUTINES)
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
        <Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Software Development Engineer Intern" />
      </label>

      <div className="field">
        <span>Your resume</span>
        <Textarea value={resume} onChange={(e) => setResume(e.target.value)} rows={9} placeholder="Paste your resume text, or upload the PDF" />
        <div className="row wrap">
          <Button variant="outline" asChild>
            <label className="cursor-pointer">
              <input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              {busy ? <Spinner label="Reading your resume" /> : <><UploadIcon /> Upload resume PDF</>}
            </label>
          </Button>
          <Button variant="link" className="h-auto p-0 text-muted-foreground"
            type="button"
            onClick={() => {
              setResume(SAMPLE_RESUME)
              setRole(SAMPLE_ROLE)
              setWeak(SAMPLE_WEAK)
            }}
          >
            Use the sample student (made up)
          </Button>
        </div>
      </div>

      <div className="field">
        <span>Weak topics you keep avoiding</span>
        <div className="chips">
          {[...new Set([...TOPIC_IDEAS, ...weak])].map((t) => (
            <Button key={t} type="button" size="sm" variant={weak.includes(t) ? 'default' : 'outline'} className="rounded-full" onClick={() => toggle(t)}>
              {t}
            </Button>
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
          <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Add your own topic" />
          <Button variant="outline" type="submit" disabled={!custom.trim()}>
            Add
          </Button>
        </form>
      </div>
      <div className="field">
        <span>What Pendy remembers about you</span>
        {Object.keys(memory).length === 0 ? (
          <p className="muted small">Nothing yet. When you answer Pendy's questions, it saves them here so it never asks twice.</p>
        ) : (
          <ul className="memory">
            {Object.entries(memory).map(([k, v]) => (
              <li key={k}>
                <span className="muted">{memoryLabel(k)}</span>
                <Input value={v} onChange={(e) => setMemory((m) => ({ ...m, [k]: e.target.value }))} aria-label={memoryLabel(k)} />
                <Button variant="link" className="h-auto p-0 text-muted-foreground"
                  type="button"
                  onClick={() =>
                    setMemory((m) => {
                      const next = { ...m }
                      delete next[k]
                      return next
                    })
                  }
                >
                  forget
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="field">
        <span>Pendy's routines (run while Pendy is open, and catch up when you come back)</span>
        <div className="routines">
          <label>
            <input
              type="checkbox"
              checked={!!routines.morning}
              onChange={(e) => setRoutines((r) => ({ ...r, morning: e.target.checked ? '08:00' : '' }))}
            />
            Morning briefing, spoken
            {routines.morning && (
              <Input type="time" value={routines.morning} onChange={(e) => setRoutines((r) => ({ ...r, morning: e.target.value }))} />
            )}
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!routines.evening}
              onChange={(e) => setRoutines((r) => ({ ...r, evening: e.target.checked ? '21:00' : '' }))}
            />
            Evening wrap-up, moves unfinished practice to tomorrow
            {routines.evening && (
              <Input type="time" value={routines.evening} onChange={(e) => setRoutines((r) => ({ ...r, evening: e.target.value }))} />
            )}
          </label>
          <label>
            <input
              type="checkbox"
              checked={routines.deadlineWatch}
              onChange={(e) => setRoutines((r) => ({ ...r, deadlineWatch: e.target.checked }))}
            />
            Deadline watch: set a reminder when an application is 2 days from its deadline
          </label>
        </div>
      </div>

      <ErrorNote message={err} />
      <div className="row">
        <span className="grow" />
        <Button
          type="button"
          disabled={!resume.trim() || !role.trim()}
          onClick={() => onSave({ resume: resume.trim(), role: role.trim(), weakTopics: weak, memory, routines })}
        >
          Save profile
        </Button>
      </div>
    </Modal>
  )
}
