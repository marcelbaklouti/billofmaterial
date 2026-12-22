import type { RiskLevel } from "@billofmaterial/sbom-core"
import { cn } from "@workspace/ui/lib/utils"

import { riskStep, type HeatStep } from "@/lib/lenses"

const STEP_COLORS: Record<HeatStep, string> = {
  0: "bg-graphite/35",
  1: "bg-[color-mix(in_oklab,var(--heat-low)_55%,var(--metal-light))]",
  2: "bg-heat-medium",
  3: "bg-heat-high",
  4: "bg-heat-critical",
}

export const RISK_LABELS: Record<RiskLevel, string> = {
  none: "No risk found",
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
}

export function HeatSwatch({
  step,
  className,
}: {
  step: HeatStep
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-3 shrink-0 rotate-45 border border-ink/50",
        STEP_COLORS[step],
        className,
      )}
    />
  )
}

export function RiskMark({ level }: { level: RiskLevel }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <HeatSwatch step={riskStep(level)} />
      <span>{RISK_LABELS[level]}</span>
    </span>
  )
}
