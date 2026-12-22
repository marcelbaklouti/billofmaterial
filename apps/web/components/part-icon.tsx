import { cn } from "@workspace/ui/lib/utils"

import type { PartShape } from "@/lib/assembly/layout"

const OUTLINES: Record<PartShape, string> = {
  gear: gearOutline(12),
  flange:
    "M24 4a20 20 0 1 0 0 40a20 20 0 1 0 0-40M24 18a6 6 0 1 0 0 12a6 6 0 1 0 0-12M24 8.5a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 1 0 0-3.6M24 36a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 1 0 0-3.6M37.700 22.200a1.800 1.800 0 1 0 0 3.600a1.800 1.800 0 1 0 0-3.600M10.300 22.200a1.800 1.800 0 1 0 0 3.600a1.800 1.800 0 1 0 0-3.600",
  ring: "M24 5a19 19 0 1 0 0 38a19 19 0 1 0 0-38M24 11a13 13 0 1 0 0 26a13 13 0 1 0 0-26M24 17a7 7 0 1 0 0 14a7 7 0 1 0 0-14",
  nut: "M24 6L39.600 15V33L24 42L8.400 33V15ZM24 16a8 8 0 1 0 0 16a8 8 0 1 0 0-16",
  bolt: "M14 7H34L38 12L34 18H14L10 12ZM18 18V42H30V18M18 24L30 27M18 30L30 33M18 36L30 39",
  washer:
    "M24 10a14 14 0 1 0 0 28a14 14 0 1 0 0-28M24 17a7 7 0 1 0 0 14a7 7 0 1 0 0-14",
}

function gearOutline(teeth: number): string {
  const points: string[] = []
  for (let tooth = 0; tooth < teeth; tooth += 1) {
    for (const [radius, fraction] of [
      [16, 0],
      [16, 0.25],
      [20, 0.36],
      [20, 0.64],
      [16, 0.75],
    ] as const) {
      const angle = ((tooth + fraction) / teeth) * Math.PI * 2
      points.push(
        `${(24 + Math.cos(angle) * radius).toFixed(2)} ${(24 + Math.sin(angle) * radius).toFixed(2)}`,
      )
    }
  }
  return `M${points.join("L")}ZM24 18a6 6 0 1 0 0 12a6 6 0 1 0 0-12`
}

export function PartIcon({
  shape,
  className,
}: {
  shape: PartShape
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={cn("shrink-0 fill-sheet stroke-ink", className)}
      strokeWidth={1.5}
      strokeLinejoin="round"
      fillRule="evenodd"
    >
      <path d={OUTLINES[shape]} />
    </svg>
  )
}
