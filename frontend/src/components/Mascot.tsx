import { useEffect, useId, useRef, useState } from 'react'

export type Mood = 'idle' | 'happy' | 'sleepy' | 'worried' | 'thinking' | 'cheer'

/** The wavy outline: a circle with 12 soft bumps. */
const BLOB = (() => {
  const pts: string[] = []
  for (let i = 0; i <= 144; i++) {
    const a = (i / 144) * Math.PI * 2
    const r = 41 + 3.4 * Math.cos(12 * a)
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`)
  }
  return `M${pts.join('L')}Z`
})()

const COLORS = { core: '#3d22d8', body: '#6f4dff', edge: '#c8b6ff', rim: '#ffc6ef' }

/** Eyes drift toward the pointer, so Pendy looks at what you're doing. */
function useLook(ref: React.RefObject<SVGSVGElement | null>, on: boolean) {
  const [look, setLook] = useState({ x: 0, y: 0 })
  useEffect(() => {
    if (!on) {
      setLook({ x: 0, y: 0 })
      return
    }
    let frame = 0
    function move(e: PointerEvent) {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = ref.current?.getBoundingClientRect()
        if (!box) return
        const dx = e.clientX - (box.left + box.width / 2)
        const dy = e.clientY - (box.top + box.height / 2)
        const d = Math.hypot(dx, dy) || 1
        const pull = Math.min(1, d / 220)
        setLook({ x: (dx / d) * 3.2 * pull, y: (dy / d) * 2.6 * pull })
      })
    }
    window.addEventListener('pointermove', move)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
    }
  }, [on, ref])
  return look
}

function Eyes({ mood, look }: { mood: Mood; look: { x: number; y: number } }) {
  const arc = (cx: number, up: boolean) => (
    <path
      key={cx}
      d={up ? `M${cx - 5} 53 Q${cx} 42 ${cx + 5} 53` : `M${cx - 5} 51 Q${cx} 56 ${cx + 5} 51`}
      fill="none"
      stroke="#fff"
      strokeWidth="3.6"
      strokeLinecap="round"
    />
  )
  if (mood === 'happy' || mood === 'cheer') return <g>{[40.5, 59.5].map((x) => arc(x, true))}</g>
  if (mood === 'sleepy') return <g>{[40.5, 59.5].map((x) => arc(x, false))}</g>
  const shift = mood === 'thinking' ? { x: 2.4, y: -3.2 } : look
  const ry = mood === 'thinking' ? 7.2 : mood === 'worried' ? 7 : 8.2
  return (
    <g className="mascot-eyes" style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}>
      {[40.5, 59.5].map((cx, i) => (
        <ellipse
          key={cx}
          cx={cx}
          cy={mood === 'worried' ? 52 : 50}
          rx={4.6}
          ry={ry}
          fill="#fff"
          transform={mood === 'worried' ? `rotate(${i ? 16 : -16} ${cx} 52)` : undefined}
        />
      ))}
    </g>
  )
}

/** Pendy: a soft, grainy blob with two eyes. Mood changes the eyes and how it moves. */
export function Mascot({
  mood = 'idle',
  size = 56,
  title,
  still = false,
}: {
  mood?: Mood
  size?: number
  title?: string
  still?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const ref = useRef<SVGSVGElement>(null)
  const look = useLook(ref, !still && (mood === 'idle' || mood === 'worried'))
  // Drawn in pixels, not a 100-unit box, so the grain stays one or two pixels at any size.
  const k = size / 100
  return (
    <svg
      ref={ref}
      className={`mascot ${still ? '' : mood}`}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={title ?? `Pendy looks ${mood}`}
    >
      <defs>
        <radialGradient id={`${id}b`} cx="44%" cy="42%" r="62%">
          <stop offset="0" stopColor={COLORS.core} />
          <stop offset="0.65" stopColor={COLORS.body} />
          <stop offset="1" stopColor={COLORS.edge} />
        </radialGradient>
        <radialGradient id={`${id}e`} cx="46%" cy="44%" r="58%">
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="1" />
        </radialGradient>
        <clipPath id={`${id}c`}>
          <path d={BLOB} transform={`scale(${k})`} />
        </clipPath>
        {/* Dither: light specks that thicken toward the edge, like risograph grain. */}
        <filter id={`${id}d`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="1" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.6 0 0 0 -0.8" result="na" />
          <feComposite in="SourceAlpha" in2="na" operator="arithmetic" k2="1" k3="-1" k4="0.5" result="diff" />
          <feComponentTransfer in="diff" result="mask">
            <feFuncA type="discrete" tableValues="0 1" />
          </feComponentTransfer>
          <feFlood floodColor={COLORS.rim} />
          <feComposite in2="mask" operator="in" />
        </filter>
      </defs>
      <g className="mascot-body">
        <path d={BLOB} transform={`scale(${k})`} fill={`url(#${id}b)`} />
        <g clipPath={`url(#${id}c)`}>
          <rect width={size} height={size} fill={`url(#${id}e)`} filter={`url(#${id}d)`} opacity="0.9" />
        </g>
      </g>
      <g transform={`scale(${k})`}>
        <Eyes mood={mood} look={look} />
      </g>
    </svg>
  )
}

export function moodLine(mood: Mood, name?: string): string {
  if (mood === 'happy' || mood === 'cheer') return 'You did it! Pendy is proud of you.'
  if (mood === 'worried') return `${name ? `"${name}"` : 'Something'} is overdue. One tiny step?`
  if (mood === 'sleepy') return "Nothing done yet today. Let's start something small."
  if (mood === 'thinking') return 'Working on it…'
  return "Ready when you are. What's one thing to start?"
}
