"use client"

import type { RemediationStep, SBOMReport } from "@billofmaterial/sbom-core"

import { formatCount } from "@/lib/format"

import { CopyButton } from "../copy-button"
import { RiskMark } from "../risk-mark"
import { describeStep } from "./part-inspector"

export function FixList({
  report,
  onSelect,
}: {
  report: SBOMReport
  onSelect: (id: string) => void
}) {
  const { steps, commands, overrides } = report.remediation
  const open = steps.filter((step) => step.action !== "covered")
  if (open.length === 0) {
    return (
      <p className="max-w-prose text-lg">
        Nothing to fix. No known vulnerabilities and no deprecated direct
        dependencies in this project.
      </p>
    )
  }
  const cleared = steps.reduce(
    (total, step) =>
      total +
      (step.toVersion || step.action === "covered" ? step.resolves.length : 0),
    0,
  )
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-8 lg:order-2">
        {commands.length > 0 && (
          <section>
            <h3 className="text-2xl">Run this</h3>
            <p className="mt-1 mb-3 max-w-prose text-graphite">
              Target versions were checked against the vulnerability database.
              {cleared > 0 &&
                ` Together with any overrides below, they clear ${formatCount(cleared, "known vulnerability", "known vulnerabilities")}.`}
            </p>
            <CodeBlock text={commands.join("\n")} />
          </section>
        )}
        {overrides && (
          <section>
            <h3 className="text-2xl">Then add this to {overrides.file}</h3>
            <p className="mt-1 mb-3 max-w-prose text-graphite">
              No release of the packages above these brings the fix yet, so the
              version has to be forced.
            </p>
            <CodeBlock text={overrides.snippet} />
            <p className="mt-4 mb-3">
              Apply it with this command.
              {overrides.note && ` ${overrides.note}`}
            </p>
            <CodeBlock text={overrides.command} />
          </section>
        )}
      </div>
      <ol className="border-t border-ink lg:order-1">
        {open.map((step) => (
          <FixItem key={step.componentId} step={step} onSelect={onSelect} />
        ))}
      </ol>
    </div>
  )
}

function FixItem({
  step,
  onSelect,
}: {
  step: RemediationStep
  onSelect: (id: string) => void
}) {
  return (
    <li className="grid gap-x-6 border-b py-3 sm:grid-cols-[7.5rem_1fr]">
      <div className="pt-0.5">
        <RiskMark level={step.level} />
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <button
            type="button"
            onClick={() => onSelect(step.componentId)}
            className="cursor-pointer text-left text-lg font-medium underline decoration-rule underline-offset-4 hover:decoration-accent"
          >
            {step.name}
          </button>
          <span className="text-graphite">{step.fromVersion}</span>
        </p>
        <p>
          {describeStep(step)}
          {step.change === "major" && step.toVersion && " (breaking)"}
        </p>
        <p className="max-w-prose text-graphite">{step.reason}</p>
        {step.covers.length > 0 && (
          <p className="max-w-prose text-graphite">
            Also clears {step.covers.join(", ")}.
          </p>
        )}
        {step.unresolved.length > 0 && (
          <p className="max-w-prose">
            Stays open: {step.unresolved.join(", ")}
          </p>
        )}
      </div>
    </li>
  )
}

export function CodeBlock({ text }: { text: string }) {
  return (
    <div className="rounded-[3px] border border-ink/40 bg-sheet">
      <pre className="p-4 font-mono text-sm leading-relaxed break-words whitespace-pre-wrap">
        <code>{text}</code>
      </pre>
      <div className="flex justify-end border-t p-2">
        <CopyButton text={text} />
      </div>
    </div>
  )
}
