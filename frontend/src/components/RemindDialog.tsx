import { BellRingIcon, CheckIcon, MailIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PushState, Remember } from '../lib/remember'
import { ErrorNote, Modal, Spinner, errorText } from './ui'

const PUSH: Record<PushState, string> = {
  on: 'On. You can tap Done or In 1 hour right on the notification.',
  off: 'A notification on this phone or laptop.',
  blocked: 'Blocked. Allow notifications for this site in your browser settings, then reload.',
  unsupported: "This browser can't do it. On an iPhone, add Pendy to your Home Screen first.",
}

/** Where Pendy may reach the person when the page is closed. */
export function RemindDialog({ remember: r, canEmail, onClose }: { remember: Remember; canEmail: boolean; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [asked, setAsked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    setErr('')
    try {
      await work()
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose} label="Reminders">
      <div className="pr-6">
        <h2 className="text-xl font-semibold">Close the tab. Pendy still remembers.</h2>
        <p className="text-muted-foreground">
          It nudges you when a task is due, and tells you when something it's working on is ready. Only you get these. It never messages anyone else.
        </p>
      </div>

      <section className="flex items-center gap-3 rounded-xl border p-4">
        <BellRingIcon className="size-5 shrink-0 text-brand" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">This device</p>
          <p className="text-sm text-muted-foreground">{PUSH[r.push]}</p>
        </div>
        {r.push === 'on' ? (
          <CheckIcon className="size-5 text-success" />
        ) : (
          <Button disabled={busy || r.push !== 'off'} onClick={() => void run(r.enablePush)}>
            Turn on
          </Button>
        )}
      </section>

      {canEmail && (
        <section className="space-y-3 rounded-xl border p-4">
          <div className="flex items-center gap-3">
            <MailIcon className="size-5 shrink-0 text-brand" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Email</p>
              <p className="truncate text-sm text-muted-foreground">
                {r.email ? `On, to ${r.email}` : asked ? `Type the 6 digits sent to ${email}.` : 'For people who ignore notifications.'}
              </p>
            </div>
            {r.email && <CheckIcon className="size-5 text-success" />}
          </div>
          {!r.email && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void run(async () => {
                  if (asked) return r.confirmEmail(code.trim())
                  await r.requestEmail(email.trim())
                  setAsked(true)
                })
              }}
            >
              {asked ? (
                <Input
                  key="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  aria-label="Code"
                />
              ) : (
                <Input
                  key="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  aria-label="Your email"
                />
              )}
              <Button type="submit" variant="outline" disabled={busy}>
                {asked ? 'Confirm' : 'Send me a code'}
              </Button>
            </form>
          )}
        </section>
      )}

      <div className="flex min-h-5 items-center gap-3">
        {busy && <Spinner label="One moment" />}
        <ErrorNote message={err} />
        <span className="flex-1" />
        {r.active && (
          <Button variant="link" className="h-auto p-0 text-muted-foreground" onClick={() => void run(r.off)}>
            Turn everything off
          </Button>
        )}
      </div>
    </Modal>
  )
}
