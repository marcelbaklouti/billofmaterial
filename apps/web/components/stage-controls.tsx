"use client"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react"
import { useId, type CSSProperties } from "react"

import { LENSES, type HeatStep, type Lens, type LensName } from "@/lib/lenses"

import { HeatSwatch } from "./risk-mark"

interface StageControlsProps {
  explode: number
  lens: Lens
  counts: number[]
  filter: HeatStep | null
  onExplode: (value: number) => void
  onLens: (name: LensName) => void
  onFilter: (step: HeatStep | null) => void
  onZoom: (factor: number) => void
  onReset: () => void
}

export function StageControls({
  explode,
  lens,
  counts,
  filter,
  onExplode,
  onLens,
  onFilter,
  onZoom,
  onReset,
}: StageControlsProps) {
  const sliderId = useId()
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div>
        <label htmlFor={sliderId} className="block font-medium">
          Pull apart
        </label>
        <input
          id={sliderId}
          type="range"
          min={0}
          max={100}
          value={Math.round(explode * 100)}
          onChange={(event) => onExplode(Number(event.target.value) / 100)}
          style={{ "--fill": `${explode * 100}%` } as CSSProperties}
          className="h-9 w-48 cursor-pointer"
        />
      </div>
      <div className="hidden gap-1 sm:flex">
        <Button
          size="icon"
          variant="quiet"
          className="size-9"
          aria-label="Zoom out"
          onClick={() => onZoom(1 / 1.35)}
        >
          <MinusIcon />
        </Button>
        <Button
          size="icon"
          variant="quiet"
          className="size-9"
          aria-label="Zoom in"
          onClick={() => onZoom(1.35)}
        >
          <PlusIcon />
        </Button>
        <Button
          size="icon"
          variant="quiet"
          className="size-9"
          aria-label="Reset the view"
          onClick={onReset}
        >
          <RotateCcwIcon />
        </Button>
      </div>
      <fieldset>
        <legend className="font-medium">Color by</legend>
        <div className="mt-1 flex rounded-[3px] border border-edge bg-sheet">
          {LENSES.map((entry) => (
            <button
              key={entry.name}
              type="button"
              title={entry.question}
              aria-pressed={entry.name === lens.name}
              onClick={() => onLens(entry.name)}
              className={cn(
                "h-9 cursor-pointer px-3 text-sm font-medium whitespace-nowrap",
                entry.name === lens.name
                  ? "bg-ink text-film"
                  : "hover:bg-ink/8",
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="basis-full">
        <ul
          aria-label={`${lens.label}, select to highlight`}
          className="flex flex-wrap gap-1.5 text-sm"
        >
          {lens.steps.map((label, index) => {
            const step = index as HeatStep
            const count = counts[index] ?? 0
            const isActive = filter === step
            return (
              <li key={label}>
                <button
                  type="button"
                  aria-pressed={isActive}
                  disabled={count === 0}
                  onClick={() => onFilter(isActive ? null : step)}
                  className={cn(
                    "flex h-9 cursor-pointer items-center gap-2 rounded-[3px] border px-2.5 transition-colors disabled:cursor-default disabled:opacity-45",
                    isActive
                      ? "border-ink bg-ink text-film"
                      : "border-rule bg-film enabled:hover:border-edge",
                  )}
                >
                  <HeatSwatch step={step} /> {label}
                  <span className={isActive ? "" : "text-graphite"}>
                    {count.toLocaleString("en-US")}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
