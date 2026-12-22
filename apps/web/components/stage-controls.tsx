"use client"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react"
import { useId } from "react"

import { LENSES, type HeatStep, type Lens, type LensName } from "@/lib/lenses"

import { HeatSwatch } from "./risk-mark"

interface StageControlsProps {
  explode: number
  lens: Lens
  onExplode: (value: number) => void
  onLens: (name: LensName) => void
  onZoom: (factor: number) => void
  onReset: () => void
}

export function StageControls({
  explode,
  lens,
  onExplode,
  onLens,
  onZoom,
  onReset,
}: StageControlsProps) {
  const sliderId = useId()
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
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
          className="h-9 w-48 cursor-pointer accent-accent"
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
        <div className="mt-1 flex rounded-[3px] border border-ink/45 bg-sheet">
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
      <ul
        aria-label={`Legend for ${lens.label}`}
        className="flex flex-wrap gap-x-4 gap-y-1 pb-1.5 text-sm"
      >
        {lens.steps.map((label, step) => (
          <li key={label} className="flex items-center gap-1.5">
            <HeatSwatch step={step as HeatStep} /> {label}
          </li>
        ))}
      </ul>
    </div>
  )
}
