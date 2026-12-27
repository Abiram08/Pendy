import { useEffect, useState } from 'react'

export interface Profile {
  resume: string
  role: string
  weakTopics: string[]
}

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

/** What the agent and checker see about the student. */
export function profileText(p: Profile | null): string {
  if (!p) return ''
  return `Target role: ${p.role || 'not given'}\nWeak topics: ${p.weakTopics.join(', ') || 'not given'}\n\nRESUME:\n${p.resume}`
}
