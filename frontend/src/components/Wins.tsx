import { useState } from 'react'
import type { Task } from '../lib/store'
import { REWARD_IDEAS, type Unlocked, type WinEntry, type useWins } from '../lib/wins'
import type { Activity } from '../lib/activity'
import { ALL_BADGES } from '../lib/badges'
import { Mascot } from './Mascot'
import { Modal } from './ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type WinsState = ReturnType<typeof useWins>

export function LevelBar({ wins }: { wins: WinsState }) {
  const { level, sparks, streak } = wins
  return (
    <div className="levelbar" title={`${sparks} sparks`}>
      <div className="level-row">
        <span>
          <b>Lv {level.number}</b> {level.name}
        </span>
        <span className="streak">{streak > 0 ? `🔥 ${streak} day${streak > 1 ? 's' : ''}` : '🔥 0'}</span>
      </div>
      <div className="bar">
        <span style={{ width: `${(level.into / level.need) * 100}%` }} />
      </div>
      <small className="muted">
        ✨ {sparks} sparks{!level.max && ` · ${level.need - level.into} to next level`}
      </small>
    </div>
  )
}

export function Celebrate({
  entry,
  reward,
  wins,
  onClose,
}: {
  entry: WinEntry
  reward?: string
  wins: WinsState
  onClose: () => void
}) {
  return (
    <Modal onClose={onClose} label="Task done">
      <div className="celebrate">
        <div className="burst" aria-hidden>
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ '--i': i } as React.CSSProperties} />
          ))}
        </div>
        <Mascot mood="happy" size={72} />
        <p className="eyebrow">Done · {entry.title}</p>
        <div className="big-points">+{entry.points} ✨</div>
        <ul className="why">
          {entry.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
        {reward ? (
          <div className="reward-card unlocked">
            <span className="lock">🔓</span>
            <span>
              <small>You earned it</small>
              <b>{reward}</b>
              <small>Go enjoy it. No guilt.</small>
            </span>
          </div>
        ) : (
          <p className="muted small">Tip: give your next task a reward. You'll want to finish it.</p>
        )}
        <LevelBar wins={wins} />
        <Button type="button" onClick={onClose}>
          Nice. What's next?
        </Button>
      </div>
    </Modal>
  )
}

export function RewardPicker({ task, onChange }: { task: Task; onChange: (reward: string | undefined) => void }) {
  const [custom, setCustom] = useState('')
  if (task.reward)
    return (
      <div className={`reward-card ${task.done ? 'unlocked' : ''}`}>
        <span className="lock">{task.done ? '🔓' : '🔒'}</span>
        <span>
          <small>{task.done ? 'You earned' : 'When you finish, you get'}</small>
          <b>{task.reward}</b>
        </span>
        {!task.done && (
          <Button variant="link" className="h-auto p-0 text-muted-foreground" type="button" onClick={() => onChange(undefined)}>
            change
          </Button>
        )}
      </div>
    )
  return (
    <div className="reward-pick">
      <p className="muted small">When I finish this, I get…</p>
      <div className="chips">
        {REWARD_IDEAS.map((r) => (
          <Button variant="outline" size="sm" className="rounded-full" type="button" key={r} onClick={() => onChange(r)}>
            {r}
          </Button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (custom.trim()) onChange(`🎁 ${custom.trim()}`)
        }}
      >
        <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="or your own: biryani with friends" maxLength={80} />
        <Button variant="outline" type="submit" disabled={!custom.trim()}>
          Set
        </Button>
      </form>
    </div>
  )
}

const KIND_LABEL = { start: 'Started', plan: 'Planned', done: 'Finished', practice: 'Mock' } as const

export function WinsView({
  wins,
  tasks,
  earned,
  activity,
}: {
  wins: WinsState
  tasks: Task[]
  earned: Set<string>
  activity: Activity[]
}) {
  const week = Date.now() - 7 * 86400000
  const doneWeek = wins.log.filter((e) => e.kind === 'done' && e.at >= week).length
  const rescued = tasks.filter((t) => t.done && t.laterCount > 0).length
  const drafted = tasks.filter((t) => t.kind === 'application' && (t.draft || t.done)).length
  const solved = tasks.filter((t) => t.kind === 'coding' && t.done).length
  const learned = tasks.filter((t) => t.kind === 'concept' && t.done).length
  const mocks = wins.log.filter((e) => e.kind === 'practice').length
  const recent = [...wins.log].reverse().slice(0, 12)
  return (
    <div className="wins">
      <LevelBar wins={wins} />
      <div className="stats">
        <div>
          <b>{wins.sparks}</b>
          <span>sparks</span>
        </div>
        <div>
          <b>{wins.streak}</b>
          <span>day streak</span>
        </div>
        <div>
          <b>{doneWeek}</b>
          <span>done this week</span>
        </div>
        <div>
          <b>{rescued}</b>
          <span>rescued from Later</span>
        </div>
      </div>
      <h3 className="section">Placement prep</h3>
      <div className="stats">
        <div>
          <b>{drafted}</b>
          <span>applications drafted</span>
        </div>
        <div>
          <b>{solved}</b>
          <span>problems solved</span>
        </div>
        <div>
          <b>{learned}</b>
          <span>concepts learned</span>
        </div>
        <div>
          <b>{mocks}</b>
          <span>mock answers</span>
        </div>
      </div>
      <p className="muted small">
        Mock answer +8 · Start a task +5 · make a plan +3 · finish +10 · before the deadline +5 · each time you'd pushed it to Later, +5 more (up to 3).
      </p>
      <h3 className="section">
        Badges · {earned.size}/{ALL_BADGES.length}
      </h3>
      <div className="badges">
        {ALL_BADGES.map((b) => (
          <div key={b.id} className={`badge ${earned.has(b.id) ? 'got' : ''}`} title={b.how}>
            <span className="badge-icon">{earned.has(b.id) ? b.icon : '🔒'}</span>
            <b>{b.name}</b>
            <small>{b.how}</small>
          </div>
        ))}
      </div>
      <h3 className="section">Rewards you've earned</h3>
      {wins.rewards.length === 0 ? (
        <p className="muted">None yet. Add a reward to a task, then finish it.</p>
      ) : (
        <ul className="chips">
          {[...wins.rewards].reverse().map((r: Unlocked) => (
            <li key={r.at} title={r.title}>
              {r.reward}
            </li>
          ))}
        </ul>
      )}
      <h3 className="section">What Pendy did on its own</h3>
      {activity.length === 0 ? (
        <p className="muted">Pendy's routines and the agent's work show up here.</p>
      ) : (
        <ul className="plain log">
          {[...activity].reverse().slice(0, 15).map((a) => (
            <li key={a.at}>
              <span className="muted">{new Date(a.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span> {a.text}
            </li>
          ))}
        </ul>
      )}
      <h3 className="section">Recent wins</h3>
      {recent.length === 0 ? (
        <p className="muted">Start any task to earn your first sparks.</p>
      ) : (
        <ul className="plain log">
          {recent.map((e) => (
            <li key={e.at}>
              <span className="muted">{KIND_LABEL[e.kind]}</span> {e.title}
              <b className="pts">+{e.points}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
