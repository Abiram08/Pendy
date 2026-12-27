import { useEffect, useMemo, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="top-[14vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogTitle className="sr-only">Commands</DialogTitle>
        <Input
          className="h-12 rounded-none border-0 border-b px-4 text-base shadow-none focus-visible:ring-0"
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
        <ul className="max-h-[50vh] overflow-y-auto p-1.5">
          {list.map((c, n) => (
            <li key={c.id}>
              <button
                type="button"
                className={cn('flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm', n === i && 'bg-accent text-accent-foreground')}
                onMouseEnter={() => setI(n)}
                onClick={() => run(c)}
              >
                <span>{c.label}</span>
                {c.hint && <kbd>{c.hint}</kbd>}
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="p-3 text-sm text-muted-foreground">No matching command</li>}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
