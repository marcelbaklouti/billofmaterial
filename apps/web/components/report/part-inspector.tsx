"use client"

import {
  formatBytes,
  type Component,
  type RemediationStep,
  type Vulnerability,
} from "@billofmaterial/sbom-core"
import { Button } from "@workspace/ui/components/button"
import { ExternalLinkIcon, XIcon } from "lucide-react"
import { Fragment, type ReactNode } from "react"

import {
  formatCompact,
  formatCount,
  formatDate,
  npmPageUrl,
} from "@/lib/format"
import { riskStep } from "@/lib/lenses"

import { HeatSwatch, RiskMark } from "../risk-mark"

interface PartInspectorProps {
  component: Component
  step: RemediationStep | null
  paths: string[][]
  onSelect: (id: string) => void
  onClose: () => void
}

const SEVERITY_STEPS = {
  critical: 4,
  high: 3,
  moderate: 2,
  unknown: 2,
  low: 1,
} as const

export function PartInspector({
  component,
  step,
  paths,
  onSelect,
  onClose,
}: PartInspectorProps) {
  const isOutdated =
    component.latestVersion !== null &&
    component.latestVersion !== component.version
  return (
    <section
      aria-label={`Details for ${component.name}`}
      className="flex max-h-full flex-col"
    >
      <div className="flex items-start gap-3 border-b p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full border border-ink font-display text-lg leading-none font-semibold">
          {component.itemNumber}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl leading-tight break-words">
            {component.name}
          </h2>
          <p>
            {component.version}
            {isOutdated && (
              <span className="text-graphite">
                , latest is {component.latestVersion}
              </span>
            )}
          </p>
        </div>
        <Button
          variant="quiet"
          size="icon"
          aria-label="Close details"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>

      <div className="space-y-5 overflow-y-auto p-4">
        {component.description && (
          <p>{component.description.replaceAll("`", "")}</p>
        )}

        <div>
          <div className="flex items-center justify-between font-medium">
            <RiskMark level={component.risk.level} />
            <span>{component.risk.score} of 100</span>
          </div>
          {component.risk.factors.length > 0 && (
            <ul className="mt-2 border-t">
              {component.risk.factors.map((factor) => (
                <li
                  key={factor.kind}
                  className="flex items-baseline justify-between gap-4 border-b py-1.5"
                >
                  <span>{factor.label}</span>
                  <span className="text-graphite">+{factor.points}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {step && (
          <InspectorSection title="What to do">
            <p className="font-medium">{describeStep(step)}</p>
            <p className="mt-1 text-graphite">{step.reason}</p>
            {step.coveredBy.length > 0 && (
              <PartLinks ids={step.coveredBy} onSelect={onSelect} />
            )}
          </InspectorSection>
        )}

        {component.vulnerabilities.length > 0 && (
          <InspectorSection title="Known vulnerabilities">
            <ul className="space-y-3">
              {component.vulnerabilities.map((vulnerability) => (
                <VulnerabilityItem
                  key={vulnerability.id}
                  vulnerability={vulnerability}
                />
              ))}
            </ul>
          </InspectorSection>
        )}

        <InspectorSection title="Why it is in here">
          {component.direct && <p>Your project asks for it directly.</p>}
          <ul className="space-y-2">
            {paths
              .filter((path) => path.length > 1)
              .map((path) => (
                <li
                  key={path.join()}
                  className="flex flex-wrap items-center gap-x-1.5"
                >
                  {path.map((id, index) => (
                    <Fragment key={id}>
                      {index > 0 && (
                        <span className="text-graphite">needs</span>
                      )}
                      {id === component.id ? (
                        <span className="font-medium">{component.name}</span>
                      ) : (
                        <PartLink id={id} onSelect={onSelect} />
                      )}
                    </Fragment>
                  ))}
                </li>
              ))}
          </ul>
          <p className="mt-2 text-graphite">
            {component.dependents.length === 0
              ? "No other package needs it."
              : `${formatCount(component.dependents.length, "package")} ${component.dependents.length === 1 ? "needs" : "need"} it.`}{" "}
            It needs {formatCount(component.dependencies.length, "package")}{" "}
            itself.
          </p>
        </InspectorSection>

        <InspectorSection title="Data sheet">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <Fact label="License">
              {component.license.expression ?? "None declared"}
            </Fact>
            <Fact label="Supplier">
              {component.supplier?.name ?? "Unknown"}
            </Fact>
            <Fact label="Published">{formatDate(component.publishedAt)}</Fact>
            <Fact label="Last release">
              {formatDate(component.latestPublishedAt)}
            </Fact>
            <Fact label="Size">
              {component.installSize === null
                ? "Unknown"
                : formatBytes(component.installSize)}
            </Fact>
            <Fact label="Downloads">
              {component.weeklyDownloads === null
                ? "Unknown"
                : `${formatCompact(component.weeklyDownloads)} last week`}
            </Fact>
            {component.scorecard !== null && (
              <Fact label="OpenSSF Scorecard">
                {component.scorecard.toFixed(1)} of 10
              </Fact>
            )}
            <Fact label="Provenance">
              {component.hasProvenance ? "Signed build" : "Not published"}
            </Fact>
            <Fact label="Used for">
              {component.scope === "production"
                ? "Production"
                : "Development only"}
            </Fact>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            {component.origin === "npm" && (
              <Button asChild size="small">
                <a
                  href={npmPageUrl(component.name, component.version)}
                  target="_blank"
                  rel="noreferrer"
                >
                  npm <ExternalLinkIcon />
                </a>
              </Button>
            )}
            {component.repository && (
              <Button asChild size="small">
                <a href={component.repository} target="_blank" rel="noreferrer">
                  Source code <ExternalLinkIcon />
                </a>
              </Button>
            )}
          </div>
        </InspectorSection>
      </div>
    </section>
  )
}

function InspectorSection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section>
      <h3 className="mb-1.5 text-lg">{title}</h3>
      {children}
    </section>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-graphite">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  )
}

function PartLink({
  id,
  onSelect,
}: {
  id: string
  onSelect: (id: string) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      className="cursor-pointer text-left font-medium break-all text-accent underline underline-offset-3"
    >
      {id}
    </button>
  )
}

function PartLinks({
  ids,
  onSelect,
}: {
  ids: string[]
  onSelect: (id: string) => void
}) {
  return (
    <p className="mt-1 flex flex-wrap gap-x-3">
      {ids.map((id) => (
        <PartLink key={id} id={id} onSelect={onSelect} />
      ))}
    </p>
  )
}

function VulnerabilityItem({
  vulnerability,
}: {
  vulnerability: Vulnerability
}) {
  const facts = [
    vulnerability.malicious
      ? "Malicious package"
      : `Severity ${vulnerability.severity}`,
    vulnerability.cvssScore !== null
      ? `CVSS ${vulnerability.cvssScore.toFixed(1)}`
      : null,
    vulnerability.knownExploited ? "actively exploited" : null,
    vulnerability.exploitProbability !== null &&
    vulnerability.exploitProbability >= 0.01
      ? `${Math.round(vulnerability.exploitProbability * 100)}% exploit likelihood`
      : null,
    vulnerability.fixedIn ? `fixed in ${vulnerability.fixedIn}` : "no fix yet",
  ].filter((fact) => fact !== null)
  return (
    <li className="flex gap-2.5">
      <HeatSwatch
        step={
          vulnerability.malicious
            ? riskStep("critical")
            : SEVERITY_STEPS[vulnerability.severity]
        }
        className="mt-1.5"
      />
      <div className="min-w-0">
        <p>{vulnerability.summary}</p>
        <p className="text-sm text-graphite">{facts.join(", ")}</p>
        <a
          href={vulnerability.url}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-accent underline underline-offset-3"
        >
          {vulnerability.id}
        </a>
      </div>
    </li>
  )
}

export function describeStep(step: RemediationStep): string {
  switch (step.action) {
    case "upgrade":
      return `Upgrade to ${step.toVersion}`
    case "covered":
      return "Nothing to do here"
    case "refresh":
      return `Update the lockfile to ${step.toVersion}`
    case "override":
      return `Force version ${step.toVersion}`
    case "replace":
      return "Replace it"
    case "remove":
      return "Remove it now"
    case "monitor":
      return "Keep an eye on it"
  }
}
