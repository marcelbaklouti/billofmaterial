import { cn } from "@workspace/ui/lib/utils"

import { PartIcon, type IconShape } from "./part-icon"

const SHAPES: Array<{ shape: IconShape; name: string; meaning: string }> = [
  {
    shape: "shaft",
    name: "Shaft",
    meaning:
      "Your project. It carries the packages from your package.json, production and development apart.",
  },
  {
    shape: "nut",
    name: "Nut",
    meaning:
      "From your package.json. Brings nothing along, so it has no holes.",
  },
  {
    shape: "bearing",
    name: "Bearing",
    meaning: "From your package.json. Brings 1 to 7 packages.",
  },
  {
    shape: "flange",
    name: "Flange",
    meaning: "From your package.json. Brings 8 to 24.",
  },
  {
    shape: "gear",
    name: "Gear",
    meaning: "From your package.json. Brings 25 or more.",
  },
  {
    shape: "bolt",
    name: "Bolt",
    meaning:
      "A package that came along. It sits in the part that brought it, one bolt for each hole.",
  },
  {
    shape: "washer-bolt",
    name: "Bolt with a washer",
    meaning: "Came along as well, and needs further packages itself.",
  },
]

export function ShapeLegend({ compact = false }: { compact?: boolean }) {
  return (
    <ul
      className={cn(
        "grid grid-cols-1",
        compact
          ? "gap-x-6 gap-y-3 sm:grid-cols-2"
          : "gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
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
