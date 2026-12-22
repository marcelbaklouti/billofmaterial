import { cn } from "@workspace/ui/lib/utils"

import type { PartShape } from "@/lib/assembly/layout"

export type IconShape = PartShape | "shaft"

function circle(radius: number, x = 24, y = 24): string {
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0Z`
}

function holes(count: number, distance: number, radius: number): string {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 - Math.PI / 2
    return circle(
      radius,
      Number((24 + Math.cos(angle) * distance).toFixed(2)),
      Number((24 + Math.sin(angle) * distance).toFixed(2)),
    )
  }).join("")
}

function toothedOutline(teeth: number): string {
  const points: string[] = []
  for (let tooth = 0; tooth < teeth; tooth += 1) {
    for (const [radius, fraction] of [
      [18.5, 0],
      [18.5, 0.25],
      [22, 0.36],
      [22, 0.64],
      [18.5, 0.75],
    ] as const) {
      const angle = ((tooth + fraction) / teeth) * Math.PI * 2
      points.push(
        `${(24 + Math.cos(angle) * radius).toFixed(2)} ${(24 + Math.sin(angle) * radius).toFixed(2)}`,
      )
    }
  }
  return `M${points.join("L")}Z`
}

const OUTLINES: Record<IconShape, string> = {
  shaft: "M4 19H44V29H4ZM10 19L14 29M18 19L22 29M26 19L30 29M34 19L38 29",
  gear: `${toothedOutline(16)}${circle(3.6)}${holes(12, 14, 1.7)}${holes(6, 8.6, 1.7)}`,
  flange: `${circle(20)}${circle(4)}${circle(8)}${holes(8, 14.5, 2.2)}`,
  bearing: `${circle(20)}${circle(11.5)}${circle(4)}${holes(8, 7.8, 1.7)}${holes(4, 15.8, 2.2)}`,
  nut: `M24 5L40.450 14.500V33.500L24 43L7.550 33.500V14.500Z${circle(8)}`,
  bolt: "M15 7H33L36 11.500L33 16H15L12 11.500ZM19 16V42H29V16M19 22L29 25M19 28L29 31M19 34L29 37",
  "washer-bolt":
    "M15 5H33L36 9.500L33 14H15L12 9.500ZM8 14H40V18H8ZM19 18V42H29V18M19 24L29 27M19 30L29 33M19 36L29 39",
}

export function PartIcon({
  shape,
  className,
}: {
  shape: IconShape
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={cn("shrink-0 fill-sheet stroke-ink", className)}
      strokeWidth={1.4}
      strokeLinejoin="round"
      fillRule="evenodd"
    >
      <path d={OUTLINES[shape]} />
    </svg>
  )
}
