import { useId } from 'react'

/** One cusped arch, the kind over a haveli door, drawn in a 200 by 120 box. */
const ARCH = 'M0 121V84a18 18 0 0 1 22-17a22 22 0 0 1 28-26a28 28 0 0 1 36-24Q96 14 100 0Q104 14 114 17a28 28 0 0 1 36 24a22 22 0 0 1 28 26a18 18 0 0 1 22 17V121Z'

/** A skyline of arches. It fills whatever width it gets, always in whole pixels of the same shape. */
export function Arches({ width = 200, className, fill = 'currentColor' }: { width?: number; className?: string; fill?: string }) {
  const id = useId().replace(/:/g, '')
  const height = width * 0.6
  return (
    <svg className={className} width="100%" height={height} aria-hidden>
      <defs>
        {/* Starting half a pattern left of the middle keeps one arch centred on every screen. */}
        <pattern id={id} width={width} height={height} patternUnits="userSpaceOnUse" patternTransform={`translate(${width / 2} 0)`}>
          <path d={ARCH} transform={`scale(${width / 200})`} fill={fill} />
        </pattern>
      </defs>
      <svg x="50%" overflow="visible">
        <rect x={-width * 20.5} width={width * 41} height={height} fill={`url(#${id})`} />
      </svg>
    </svg>
  )
}

/** The four-pointed star Indian signboards put between words. */
export function Spark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 0Q13.6 10.4 24 12Q13.6 13.6 12 24Q10.4 13.6 0 12Q10.4 10.4 12 0Z" />
    </svg>
  )
}
