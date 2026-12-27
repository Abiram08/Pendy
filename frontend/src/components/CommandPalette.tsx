import { useEffect, useMemo, useRef, useState } from 'react'

export interface Command {
  id: string
  label: string
  hint?: string
  run: () => void
}

export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useMemo(
    () => commands.filter((c) => `${c.label} ${c.hint ?? ''}`.toLowerCase().includes(q.toLowerCase())),
    [commands, q],
  )

  useEffect(() => input.current?.focus(), [])

  function run(c?: Command) {
    if (!c) return
    onClose()
    c.run()
  }

  return (
    <div className="overlay top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Commands">
        <input
          ref={input}
          value={q}
          placeholder="Type a command…"
          onChange={(e) => {
            setQ(e.target.value)
            setI(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') setI((n) => Math.min(n + 1, list.length - 1))
            if (e.key === 'ArrowUp') setI((n) => Math.max(n - 1, 0))
            if (e.key === 'Enter') run(list[i])
          }}
        />
        <ul>
          {list.map((c, n) => (
            <li key={c.id}>
              <button type="button" className={n === i ? 'active' : ''} onMouseEnter={() => setI(n)} onClick={() => run(c)}>
                <span>{c.label}</span>
                {c.hint && <kbd>{c.hint}</kbd>}
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="muted empty">No matching command</li>}
        </ul>
      </div>
    </div>
  )
}
