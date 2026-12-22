import type { PartShape } from "@/lib/assembly/layout"
import { cn } from "@workspace/ui/lib/utils"

import { PartIcon } from "./part-icon"

const SHAPES: Array<{ shape: PartShape; name: string; meaning: string }> = [
  {
    shape: "gear",
    name: "Gear",
    meaning: "In your package.json. Brings 25 or more other packages.",
  },
  {
    shape: "flange",
    name: "Flange",
    meaning: "In your package.json. Brings 8 to 24.",
  },
  {
    shape: "ring",
    name: "Bearing",
    meaning: "In your package.json. Brings 2 to 7.",
  },
  {
    shape: "nut",
    name: "Nut",
    meaning: "In your package.json. Brings one at most.",
  },
  {
    shape: "washer",
    name: "Washer",
    meaning: "Brought in by another package, and needs more itself.",
  },
  {
    shape: "bolt",
    name: "Bolt",
    meaning: "Brought in by another package. Needs nothing else.",
  },
]

export function ShapeLegend({ compact = false }: { compact?: boolean }) {
  return (
    <ul
      className={cn(
        "grid grid-cols-1",
        compact
          ? "gap-x-6 gap-y-2 sm:grid-cols-2"
          : "gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3",
      )}
    >
      {SHAPES.map(({ shape, name, meaning }) => (
        <li
          key={shape}
          className={cn("flex items-start", compact ? "gap-3" : "gap-4")}
        >
          <PartIcon shape={shape} className={compact ? "size-9" : "size-14"} />
          <div>
            <p
              className={cn(
                "font-display leading-tight font-semibold",
                compact ? "text-lg" : "text-xl",
              )}
            >
              {name}
            </p>
            <p className={cn("text-graphite", compact ? "text-sm" : "mt-1")}>
              {meaning}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}
