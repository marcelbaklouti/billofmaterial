"use client"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import type { AnalysisProgress } from "@/lib/use-analysis"

import { RiskMark } from "./risk-mark"

const STAGES = [
  { stage: "resolving", label: "Find the installed versions" },
  { stage: "vulnerabilities", label: "Check for known vulnerabilities" },
  { stage: "inspecting", label: "Inspect every package" },
  { stage: "remediation", label: "Work out what to fix" },
] as const

export function ProgressPanel({
  progress,
  onCancel,
}: {
  progress: AnalysisProgress
  onCancel: () => void
}) {
  const stages = STAGES.filter(
    (entry) => entry.stage !== "resolving" || progress.resolves,
  )
  const current = stages.findIndex((entry) => entry.stage === progress.stage)
  return (
    <div className="w-full max-w-[26rem]">
      <h1 className="text-5xl break-words md:text-6xl">
        Taking {progress.projectName} apart
      </h1>
      <ol className="mt-6 space-y-2 text-lg">
        {stages.map((entry, index) => {
          const isCurrent = index === current
          const isDone = current > index
          return (
            <li
              key={entry.stage}
              aria-current={isCurrent ? "step" : undefined}
              className={cn(
                "relative flex items-baseline justify-between gap-4 border-b pb-2",
                isCurrent ? "border-edge font-medium" : "border-rule",
                !isCurrent && !isDone && "text-graphite",
              )}
            >
              {isCurrent && (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-px left-0 h-0.5 bg-ink transition-[width] duration-200"
                  style={{
                    width:
                      entry.stage === "inspecting" && progress.total > 0
                        ? `${(progress.completed / progress.total) * 100}%`
                        : "12%",
                  }}
                />
              )}
              <span>{entry.label}</span>
              <span>
                {isDone && "Done"}
                {isCurrent &&
                  entry.stage === "resolving" &&
                  progress.resolved > 0 &&
                  progress.resolved.toLocaleString("en-US")}
                {isCurrent &&
                  entry.stage === "inspecting" &&
                  `${progress.completed.toLocaleString("en-US")} of ${progress.total.toLocaleString("en-US")}`}
              </span>
            </li>
          )
        })}
      </ol>
      <p className="sr-only" role="status">
        {stages[current]?.label ?? "Reading the project"}
      </p>
      {progress.hot.length > 0 && (
        <div className="mt-6">
          <h2 className="text-xl">High risk so far</h2>
          <ul className="mt-2 space-y-1">
            {progress.hot.map((part) => (
              <li key={part.id} className="flex items-center gap-2">
                <RiskMark level={part.level} /> {part.id}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button className="mt-6" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}
