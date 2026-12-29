import { useEffect, useRef } from 'react'

const CELL = 16
const GAP = 2
const FRAME_MS = 300

/**
 * Palest to deepest. Each alpha is the most that colour can carry on paper while muted text over it keeps 4.5:1,
 * so `strength` below may go past 1 only where no text can sit.
 */
const INKS = [
  ['#ccd8ff', 0.85],
  ['#a3b5fd', 0.42],
  ['#8fa3fb', 0.33],
  ['#3333cc', 0.14],
] as const

/** Ordered dither: which cells of each 4x4 block light up first as a cloud thickens. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16)

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => n * n * (3 - 2 * n)
const ramp = (from: number, to: number, n: number) => smooth(clamp((n - from) / (to - from)))

function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth value noise, 0 to 1. */
function noise(x: number, y: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const u = smooth(x - ix)
  const top = hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u
  const low = hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u
  const v = smooth(y - iy)
  return top * (1 - v) + low * v
}

/** How strongly a spot may be inked: quiet behind the text column, full in the margins and along the top. */
function strength(x: number, y: number, width: number, column: number) {
  const off = Math.abs(x - width / 2)
  const edge = Math.min(column / 2, width / 2 - CELL)
  const reading = Math.min(336, edge - CELL)
  const side = 0.22 + 0.5 * ramp(reading, Math.max(edge, reading + CELL), off)
  const margin = 1.1 * ramp(edge, edge + 4 * CELL, off)
  return Math.max(side + margin, 1 - ramp(20, 150, y))
}

function paint(canvas: HTMLCanvasElement, column: number, now: number) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = canvas.width / canvas.clientWidth
  // Whole device pixels, so every square stays crisp at any zoom.
  const cell = Math.round(CELL * dpr)
  const size = cell - Math.round(GAP * dpr)
  const t = now / 1000
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  for (let row = 0; row * cell < canvas.height; row++) {
    for (let col = 0; col * cell < canvas.width; col++) {
      const cloud = 0.68 * noise(col / 9 + t * 0.035, row / 6 - t * 0.012) + 0.32 * noise(col / 3.5 - t * 0.03, row / 3 + t * 0.04)
      const thick = ramp(0.3, 0.86, cloud)
      const lit = clamp((thick - BAYER[(row % 4) * 4 + (col % 4)]) * 5)
      if (!lit) continue
      const [color, alpha] = INKS[thick > 0.94 ? 3 : thick > 0.62 ? 2 : thick > 0.34 ? 1 : 0]
      ctx.fillStyle = color
      ctx.globalAlpha = Math.min(1, lit * alpha * strength(((col + 0.5) * cell) / dpr, (row * cell) / dpr, canvas.clientWidth, column))
      ctx.fillRect(col * cell, row * cell, size, size)
    }
  }
}

/** Dithered clouds behind the whole page. `column` is how wide the text gets, in CSS pixels. */
export function Pixels({ column }: { column: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer = 0
    const draw = () => paint(canvas, column, still.matches ? 0 : performance.now())
    const run = () => {
      clearInterval(timer)
      if (!still.matches && !document.hidden) timer = window.setInterval(draw, FRAME_MS)
    }
    const fit = () => {
      canvas.width = Math.round(canvas.clientWidth * devicePixelRatio)
      canvas.height = Math.round(canvas.clientHeight * devicePixelRatio)
      draw()
    }
    const onMotion = () => {
      draw()
      run()
    }
    fit()
    run()
    const observer = new ResizeObserver(fit)
    observer.observe(canvas)
    // Zoom and moving between screens change the pixel ratio, sometimes without changing the canvas size.
    window.addEventListener('resize', fit)
    document.addEventListener('visibilitychange', run)
    still.addEventListener('change', onMotion)
    return () => {
      clearInterval(timer)
      observer.disconnect()
      window.removeEventListener('resize', fit)
      document.removeEventListener('visibilitychange', run)
      still.removeEventListener('change', onMotion)
    }
  }, [column])

  return <canvas ref={ref} className="pointer-events-none fixed inset-0 -z-10 size-full" aria-hidden />
}
