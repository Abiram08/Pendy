import { useCallback, useEffect, useState } from 'react'
import { todayISO } from './api'
import type { Task } from './store'

export type WinKind = 'start' | 'plan' | 'done' | 'practice'

export interface WinEntry {
  at: number
  date: string
  taskId: string
  title: string
  kind: WinKind
  points: number
  why: string[]
}

export interface Unlocked {
  taskId: string
  title: string
  reward: string
  at: number
}

interface Wins {
  log: WinEntry[]
  rewards: Unlocked[]
}

const KEY = 'pendy.wins.v1'
const PER_LEVEL = 60
export const LEVELS = ['Starter', 'Mover', 'Doer', 'Finisher', 'Unstoppable', 'Legend']

export const REWARD_IDEAS = ['☕ A chai break', '📺 One episode', '🍫 Something sweet', '🎮 20 minutes of a game', '🚶 A walk outside', '📱 Guilt-free scrolling']

function load(): Wins {
  try {
    return { log: [], rewards: [], ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { log: [], rewards: [] }
  }
}

export function level(sparks: number) {
  const i = Math.min(Math.floor(sparks / PER_LEVEL), LEVELS.length - 1)
  const max = i === LEVELS.length - 1
  return { name: LEVELS[i], number: i + 1, into: max ? PER_LEVEL : sparks - i * PER_LEVEL, need: PER_LEVEL, max }
}

/** Consecutive days, ending today (or yesterday, so the streak isn't lost before you act today), with a win. */
export function streak(log: WinEntry[]): number {
  const days = new Set(log.map((e) => e.date))
  const d = new Date()
  if (!days.has(todayISO(d))) d.setDate(d.getDate() - 1)
  let n = 0
  while (days.has(todayISO(d))) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}

function pointsFor(kind: WinKind, task: Task): { points: number; why: string[] } {
  if (kind === 'start') return { points: 5, why: ['Started +5'] }
  if (kind === 'plan') return { points: 3, why: ['Made a plan +3'] }
  if (kind === 'practice') return { points: 8, why: ['Answered a mock question +8'] }
  const why = ['Done +10']
  let points = 10
  if (task.due && todayISO() <= task.due) {
    points += 5
    why.push('Before the deadline +5')
  }
  if (task.laterCount > 0) {
    const bonus = 5 * Math.min(task.laterCount, 3)
    points += bonus
    why.push(`Beat "Later" ×${task.laterCount} +${bonus}`)
  }
  return { points, why }
}

export function useWins() {
  const [wins, setWins] = useState<Wins>(load)

  useEffect(() => localStorage.setItem(KEY, JSON.stringify(wins)), [wins])

  const sparks = wins.log.reduce((sum, e) => sum + e.points, 0)

  /** Awards once per task for "done" and "plan", once per task per day for "start". Returns the entry, or null. */
  const award = useCallback(
    (kind: WinKind, task: Task): WinEntry | null => {
      const date = todayISO()
      const already = wins.log.some((e) => e.taskId === task.id && e.kind === kind && (kind !== 'start' || e.date === date))
      if (already) return null
      const entry: WinEntry = { at: Date.now(), date, taskId: task.id, title: task.title, kind, ...pointsFor(kind, task) }
      setWins((w) => ({
        log: [...w.log, entry],
        rewards:
          kind === 'done' && task.reward ? [...w.rewards, { taskId: task.id, title: task.title, reward: task.reward, at: entry.at }] : w.rewards,
      }))
      return entry
    },
    [wins.log],
  )

  return { log: wins.log, rewards: wins.rewards, sparks, award, streak: streak(wins.log), level: level(sparks) }
}
