export function todayISO(d = new Date()): string {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 10)
}

/** A link with ?code=... lets this browser use Pendy when the owner has made it invite-only. */
const invite = (() => {
  const code = new URLSearchParams(location.search).get('code')
  try {
    if (code) localStorage.setItem('pendy.invite', code)
    return code ?? localStorage.getItem('pendy.invite') ?? ''
  } catch {
    return code ?? ''
  }
})()

export const hasInvite = () => !!invite
export const inviteHeader: Record<string, string> = invite ? { 'X-Pendy-Invite': encodeURIComponent(invite) } : {}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Something went wrong (${res.status}).`
    try {
      const body = await res.json()
      if (body?.detail) message = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* keep default */
    }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

export async function postJSON<T>(path: string, body: object): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...inviteHeader },
    body: JSON.stringify({ today: todayISO(), ...body }),
  })
  return handle<T>(res)
}

export async function postForm<T>(path: string, fields: Record<string, string | Blob>, filename?: string): Promise<T> {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value instanceof Blob) form.append(key, value, filename ?? (value instanceof File ? value.name : 'clip.webm'))
    else form.append(key, value)
  }
  return handle<T>(await fetch(path, { method: 'POST', headers: inviteHeader, body: form }))
}

export async function getJSON<T>(path: string): Promise<T> {
  return handle<T>(await fetch(path))
}

export function audioName(blob: Blob): string {
  if (blob.type.includes('mp4')) return 'clip.m4a'
  if (blob.type.includes('ogg')) return 'clip.ogg'
  return 'clip.webm'
}

let current: HTMLAudioElement | null = null

export function playBase64(b64: string): HTMLAudioElement {
  current?.pause()
  current = new Audio(`data:audio/mpeg;base64,${b64}`)
  // A browser may refuse sound before the first tap on the page. The words are on screen either way.
  current.play().catch(() => {})
  return current
}

export async function speak(text: string, lang: string): Promise<void> {
  const { audio } = await postJSON<{ audio: string }>('/api/tts', { text, lang })
  playBase64(audio)
}
