import { cn } from "@workspace/ui/lib/utils"

const UPPER_HALF =
  "M21.07 74.58L18.02 71.01L7.71 74.57L2.86 62.87L12.67 58.1L12.3 53.42L12.67 48.74L2.86 43.97L7.71 32.27L18.02 35.84L21.07 32.27L24.64 29.22L21.07 18.91L32.77 14.06L37.54 23.87L42.22 23.5L46.9 23.87L51.67 14.06L63.37 18.91L59.81 29.22L63.38 32.27L51.56 44.09L38.81 40.67L29.47 50.01L32.89 62.76Z"
const LOWER_HALF =
  "M78.93 25.42L81.98 28.99L92.29 25.43L97.14 37.13L87.33 41.9L87.7 46.58L87.33 51.26L97.14 56.03L92.29 67.73L81.98 64.16L78.93 67.73L75.36 70.78L78.93 81.09L67.23 85.94L62.46 76.13L57.78 76.5L53.1 76.13L48.33 85.94L36.63 81.09L40.19 70.78L36.62 67.73L48.44 55.91L61.19 59.33L70.53 49.99L67.11 37.24Z"

const HALF =
  "transition-transform duration-500 ease-out motion-reduce:transition-none"

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-6 6 112 88"
      aria-hidden="true"
      className={cn("fill-current", className)}
    >
      <path
        d={UPPER_HALF}
        className={cn(
          HALF,
          "group-hover/logo:translate-x-[6px] group-hover/logo:-translate-y-[-6px]",
        )}
      />
      <path
        d={LOWER_HALF}
        className={cn(
          HALF,
          "group-hover/logo:-translate-x-[6px] group-hover/logo:-translate-y-[6px]",
        )}
      />
    </svg>
  )
}
