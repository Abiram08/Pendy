export type Mood = 'idle' | 'happy' | 'sleepy' | 'worried'

/** Pendy, a little pixel robot. Each string row is 12 pixels: B body, D dark, E eye, W white, A antenna, M mouth. */
const BASE = [
  '.....AA.....',
  '.....DD.....',
  '..DDDDDDDD..',
  '.DBBBBBBBBD.',
  '.DBWWBBWWBD.',
  '.DBWEBBWEBD.',
  '.DBBBBBBBBD.',
  '.DBBMMMMBBD.',
  '..DDDDDDDD..',
  '...DBBBBD...',
  '..DBBDDBBD..',
  '..DD....DD..',
]

const FLAT = '.DBBBBBBBBD.'
const FACES: Record<Mood, { eyes: [string, string]; mouth: [string, string] }> = {
  idle: { eyes: ['.DBWWBBWWBD.', '.DBWEBBWEBD.'], mouth: [FLAT, '.DBBMMMMBBD.'] },
  happy: { eyes: ['.DBBEBBEBBD.', '.DBEBEEBEBD.'], mouth: ['.DBMBBBBMBD.', '.DBBMMMMBBD.'] },
  sleepy: { eyes: [FLAT, '.DBEEBBEEBD.'], mouth: [FLAT, '.DBBBMMBBBD.'] },
  worried: { eyes: ['.DBWWBBWWBD.', '.DBEWBBWEBD.'], mouth: ['.DBBMMMMBBD.', '.DBMBBBBMBD.'] },
}

const COLORS: Record<string, string> = {
  B: '#8fa8ff',
  D: '#26244a',
  E: '#26244a',
  W: '#ffffff',
  A: '#f2a93b',
  M: '#26244a',
}

export function Mascot({ mood = 'idle', size = 56, title }: { mood?: Mood; size?: number; title?: string }) {
  const rows = [...BASE]
  rows[4] = FACES[mood].eyes[0]
  rows[5] = FACES[mood].eyes[1]
  rows[6] = FACES[mood].mouth[0]
  rows[7] = FACES[mood].mouth[1]
  return (
    <svg
      className={`mascot ${mood}`}
      width={size}
      height={size}
      viewBox="0 0 12 12"
      shapeRendering="crispEdges"
      role="img"
      aria-label={title ?? `Pendy looks ${mood}`}
    >
      {rows.flatMap((row, y) =>
        [...row].map((c, x) => (c === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={COLORS[c]} />)),
      )}
    </svg>
  )
}

export function moodLine(mood: Mood, name?: string): string {
  if (mood === 'happy') return 'You did it! Pendy is proud of you.'
  if (mood === 'worried') return `${name ? `"${name}"` : 'Something'} is overdue. One tiny step?`
  if (mood === 'sleepy') return "Nothing done yet today. Let's start something small."
  return "Ready when you are. What's one thing to start?"
}
