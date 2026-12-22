import type { Severity } from "./types.js"

const ATTACK_VECTOR: Record<string, number> = {
  N: 0.85,
  A: 0.62,
  L: 0.55,
  P: 0.2,
}
const ATTACK_COMPLEXITY: Record<string, number> = { L: 0.77, H: 0.44 }
const PRIVILEGES: Record<string, number> = { N: 0.85, L: 0.62, H: 0.27 }
const PRIVILEGES_CHANGED: Record<string, number> = { N: 0.85, L: 0.68, H: 0.5 }
const INTERACTION: Record<string, number> = { N: 0.85, R: 0.62 }
const IMPACT: Record<string, number> = { H: 0.56, L: 0.22, N: 0 }

export function scoreFromVector(vector: string): number | null {
  if (!/^CVSS:3\.[01]\//.test(vector)) return null
  const metrics = Object.fromEntries(
    vector
      .split("/")
      .slice(1)
      .map((entry) => entry.split(":") as [string, string]),
  )
  const scopeChanged = metrics.S === "C"
  const values = [
    ATTACK_VECTOR[metrics.AV ?? ""],
    ATTACK_COMPLEXITY[metrics.AC ?? ""],
    (scopeChanged ? PRIVILEGES_CHANGED : PRIVILEGES)[metrics.PR ?? ""],
    INTERACTION[metrics.UI ?? ""],
    IMPACT[metrics.C ?? ""],
    IMPACT[metrics.I ?? ""],
    IMPACT[metrics.A ?? ""],
  ]
  if (values.some((value) => value === undefined)) return null
  const [
    attackVector,
    attackComplexity,
    privileges,
    interaction,
    confidentiality,
    integrity,
    availability,
  ] = values as [number, number, number, number, number, number, number]

  const impactBase =
    1 - (1 - confidentiality) * (1 - integrity) * (1 - availability)
  const impact = scopeChanged
    ? 7.52 * (impactBase - 0.029) - 3.25 * (impactBase - 0.02) ** 15
    : 6.42 * impactBase
  if (impact <= 0) return 0
  const exploitability =
    8.22 * attackVector * attackComplexity * privileges * interaction
  const combined = scopeChanged
    ? 1.08 * (impact + exploitability)
    : impact + exploitability
  return roundUp(Math.min(combined, 10))
}

function roundUp(value: number): number {
  const scaled = Math.round(value * 100_000)
  return scaled % 10_000 === 0
    ? scaled / 100_000
    : (Math.floor(scaled / 10_000) + 1) / 10
}

export function severityFromScore(score: number | null): Severity {
  if (score === null) return "unknown"
  if (score >= 9) return "critical"
  if (score >= 7) return "high"
  if (score >= 4) return "moderate"
  return "low"
}

const SEVERITY_NAMES: Record<string, Severity> = {
  CRITICAL: "critical",
  HIGH: "high",
  MODERATE: "moderate",
  MEDIUM: "moderate",
  LOW: "low",
}

export function severityFromLabel(label: string | null): Severity | null {
  return label ? (SEVERITY_NAMES[label.toUpperCase()] ?? null) : null
}

export const SEVERITY_ORDER: Severity[] = [
  "critical",
  "high",
  "moderate",
  "unknown",
  "low",
]

export function compareSeverity(left: Severity, right: Severity): number {
  return SEVERITY_ORDER.indexOf(left) - SEVERITY_ORDER.indexOf(right)
}
