import type { Task } from './store'
import type { Unlocked, WinEntry } from './wins'

export interface Badge {
  id: string
  icon: string
  name: string
  how: string
}

interface Facts {
  log: WinEntry[]
  rewards: Unlocked[]
  tasks: Task[]
  streak: number
}

const count = (log: WinEntry[], kind: WinEntry['kind']) => log.filter((e) => e.kind === kind).length

const RULES: (Badge & { earned: (f: Facts) => boolean })[] = [
  { id: 'first-step', icon: '🌱', name: 'First Step', how: 'Start any task', earned: (f) => count(f.log, 'start') >= 1 },
  { id: 'first-win', icon: '✅', name: 'First Win', how: 'Finish a task', earned: (f) => count(f.log, 'done') >= 1 },
  { id: 'planner', icon: '🗓', name: 'Planner', how: 'Make 3 if-then plans', earned: (f) => count(f.log, 'plan') >= 3 },
  {
    id: 'later-slayer',
    icon: '🗡',
    name: 'Later Slayer',
    how: "Finish a task you'd pushed to Later 3 times",
    earned: (f) => f.tasks.some((t) => t.done && t.laterCount >= 3),
  },
  {
    id: 'paper-tamer',
    icon: '📄',
    name: 'Paper Tamer',
    how: 'Finish a task you scanned from paper',
    earned: (f) => f.tasks.some((t) => t.done && t.source),
  },
  {
    id: 'early-bird',
    icon: '🐦',
    name: 'Early Bird',
    how: 'Finish 3 tasks before their deadline',
    earned: (f) => f.log.filter((e) => e.kind === 'done' && e.why.some((w) => w.startsWith('Before'))).length >= 3,
  },
  { id: 'treat', icon: '🎁', name: 'Treat Yourself', how: 'Unlock 3 rewards', earned: (f) => f.rewards.length >= 3 },
  { id: 'on-fire', icon: '🔥', name: 'On Fire', how: 'Keep a 3-day streak', earned: (f) => f.streak >= 3 },
  { id: 'week-warrior', icon: '🏆', name: 'Week Warrior', how: 'Keep a 7-day streak', earned: (f) => f.streak >= 7 },
  { id: 'ten-down', icon: '💪', name: 'Ten Down', how: 'Finish 10 tasks', earned: (f) => count(f.log, 'done') >= 10 },
]

export const ALL_BADGES: Badge[] = RULES.map(({ id, icon, name, how }) => ({ id, icon, name, how }))

export function earnedBadges(f: Facts): Set<string> {
  return new Set(RULES.filter((r) => r.earned(f)).map((r) => r.id))
}

const SEEN = 'pendy.badges.seen'

export function seenBadges(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

export function markSeen(ids: Set<string>) {
  localStorage.setItem(SEEN, JSON.stringify([...ids]))
}
