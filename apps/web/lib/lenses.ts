import type {
  Component,
  LicenseCategory,
  RiskLevel,
} from "@billofmaterial/sbom-core"

export type LensName = "risk" | "license" | "age" | "size"

export type HeatStep = 0 | 1 | 2 | 3 | 4

export interface Lens {
  name: LensName
  label: string
  question: string
  steps: [string, string, string, string, string]
  heatOf: (component: Component) => HeatStep
}

const RISK_STEPS: Record<RiskLevel, HeatStep> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
}

const LICENSE_STEPS: Record<LicenseCategory, HeatStep> = {
  permissive: 0,
  "weak-copyleft": 1,
  unknown: 2,
  "strong-copyleft": 3,
  "network-copyleft": 4,
  restricted: 4,
}

const YEAR = 365.25 * 24 * 60 * 60 * 1000
const MEGABYTE = 1_000_000

function stepFor(
  value: number,
  limits: [number, number, number, number],
): HeatStep {
  const step = limits.findIndex((limit) => value < limit)
  return (step === -1 ? 4 : step) as HeatStep
}

export function riskStep(level: RiskLevel): HeatStep {
  return RISK_STEPS[level]
}

export function heatValue(step: HeatStep): number {
  return step / 4
}

export const LENSES: Lens[] = [
  {
    name: "risk",
    label: "Risk",
    question: "What should I worry about?",
    steps: ["None", "Low", "Medium", "High", "Critical"],
    heatOf: (component) => RISK_STEPS[component.risk.level],
  },
  {
    name: "license",
    label: "License",
    question: "What am I allowed to do with it?",
    steps: [
      "Permissive",
      "Weak copyleft",
      "Unknown",
      "Strong copyleft",
      "Network copyleft or restricted",
    ],
    heatOf: (component) => LICENSE_STEPS[component.license.category],
  },
  {
    name: "age",
    label: "Last release",
    question: "Is anyone still working on it?",
    steps: [
      "Under 1 year",
      "1 to 2 years",
      "2 to 4 years",
      "4 to 6 years",
      "Over 6 years",
    ],
    heatOf: (component) =>
      component.latestPublishedAt
        ? stepFor(
            (Date.now() - Date.parse(component.latestPublishedAt)) / YEAR,
            [1, 2, 4, 6],
          )
        : 0,
  },
  {
    name: "size",
    label: "Size",
    question: "What takes up the space?",
    steps: [
      "Under 0.2 MB",
      "0.2 to 1 MB",
      "1 to 5 MB",
      "5 to 20 MB",
      "Over 20 MB",
    ],
    heatOf: (component) =>
      stepFor((component.installSize ?? 0) / MEGABYTE, [0.2, 1, 5, 20]),
  },
]
