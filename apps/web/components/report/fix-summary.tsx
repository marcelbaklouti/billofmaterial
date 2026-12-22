"use client"

import type { SBOMReport } from "@billofmaterial/sbom-core"
import { Button } from "@workspace/ui/components/button"

import { formatCount } from "@/lib/format"
import { riskStep } from "@/lib/lenses"

import { HeatSwatch, RISK_LABELS } from "../risk-mark"
import { describeStep } from "./part-inspector"

const VISIBLE_STEPS = 5

export function FixSummary({
  report,
  onSelect,
  onShowAll,
}: {
  report: SBOMReport
  onSelect: (id: string) => void
  onShowAll: () => void
}) {
  const steps = report.remediation.steps.filter(
    (step) => step.action !== "covered",
  )
  if (steps.length === 0) {
    return (
      <section className="p-4">
        <h2 className="text-2xl">Nothing to fix</h2>
        <p className="mt-1 text-graphite">
          Click any part of the model to see where the package comes from and
          what it needs.
        </p>
      </section>
    )
  }
  return (
    <section aria-label="Fix these first">
      <h2 className="p-4 pb-3 text-2xl">Fix these first</h2>
      <ol className="border-t">
        {steps.slice(0, VISIBLE_STEPS).map((step) => (
          <li key={step.componentId} className="border-b">
            <button
              type="button"
              onClick={() => onSelect(step.componentId)}
              className="flex w-full cursor-pointer items-start gap-3 px-4 py-2.5 text-left outline-offset-[-2px] hover:bg-ink/6"
            >
              <HeatSwatch step={riskStep(step.level)} className="mt-1.5" />
              <span className="min-w-0">
                <span className="block font-medium break-words">
                  {step.name}{" "}
                  <span className="font-normal text-graphite">
                    {step.fromVersion}
                  </span>
                </span>
                <span className="block text-sm text-graphite">
                  <span className="sr-only">{RISK_LABELS[step.level]}. </span>
                  {describeStep(step)}
                  {step.change === "major" && " (breaking)"}
                  {step.covers.length > 0 &&
                    `, also clears ${formatCount(step.covers.length, "package")}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="p-4">
        <Button variant="primary" className="w-full" onClick={onShowAll}>
          See the full fix list
        </Button>
      </div>
    </section>
  )
}
