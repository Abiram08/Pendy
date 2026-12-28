import { useEffect, useState } from 'react'

export interface Routines {
  /** "HH:MM" or "" when off */
  morning: string
  evening: string
  deadlineWatch: boolean
}

export interface Profile {
  resume: string
  role: string
  weakTopics: string[]
  /** Details the student told the agent once, so it never asks again. Editable. */
  memory?: Record<string, string>
  routines?: Routines
}

export const DEFAULT_ROUTINES: Routines = { morning: '08:00', evening: '21:00', deadlineWatch: true }

const KEY = 'pendy.profile.v1'

export const TOPIC_IDEAS = [
  'Arrays',
  'Strings',
  'Hashing',
  'Linked lists',
  'Trees',
  'Graphs',
  'Dynamic programming',
  'Recursion and backtracking',
  'SQL',
  'OOP',
  'Operating systems',
  'DBMS',
  'Computer networks',
  'System design basics',
  'Behavioural questions',
]

export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Profile | null
    } catch {
      return null
    }
  })
  useEffect(() => {
    if (profile) localStorage.setItem(KEY, JSON.stringify(profile))
  }, [profile])
  return [profile, setProfile] as const
}

export const memoryLabel = (key: string) => key.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

export const EMPTY_PROFILE: Profile = { resume: '', role: '', weakTopics: [] }

/** What the agent and checker see about the person. */
export function profileText(p: Profile | null): string {
  if (!p) return ''
  const memory = Object.entries(p.memory ?? {})
    .filter(([, v]) => v.trim())
    .map(([k, v]) => `- ${memoryLabel(k)}: ${v}`)
    .join('\n')
  return [
    p.role && `Target role: ${p.role}`,
    p.weakTopics.length > 0 && `Weak topics: ${p.weakTopics.join(', ')}`,
    memory && `Details they already gave Pendy (use these, do not ask again):\n${memory}`,
    p.resume && `RESUME:\n${p.resume}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}
