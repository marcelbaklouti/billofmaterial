import semver from "semver"

import { SEVERITY_ORDER } from "./cvss.js"
import { DAY } from "./sources/http.js"
import type {
  Component,
  RiskAssessment,
  RiskFactor,
  RiskLevel,
  Severity,
} from "./types.js"

type RiskSubject = Omit<Component, "risk" | "itemNumber">

const SEVERITY_POINTS: Record<Severity, number> = {
  critical: 70,
  high: 50,
  moderate: 25,
  unknown: 25,
  low: 10,
}

const LEVEL_THRESHOLDS: Array<[number, RiskLevel]> = [
  [70, "critical"],
  [45, "high"],
  [20, "medium"],
  [1, "low"],
]

export const RISK_LEVELS: RiskLevel[] = [
  "critical",
  "high",
  "medium",
  "low",
  "none",
]

export function compareRisk(left: RiskLevel, right: RiskLevel): number {
  return RISK_LEVELS.indexOf(left) - RISK_LEVELS.indexOf(right)
}

export function meetsRiskLevel(
  level: RiskLevel,
  threshold: RiskLevel,
): boolean {
  return compareRisk(level, threshold) <= 0
}

export function assessRisk(
  component: RiskSubject,
  now: number = Date.now(),
): RiskAssessment {
  const factors: RiskFactor[] = [
    ...vulnerabilityFactors(component),
    ...maintenanceFactors(component, now),
    ...supplyChainFactors(component, now),
  ]
  const score = Math.min(
    100,
    factors.reduce((total, factor) => total + factor.points, 0),
  )
  const level =
    LEVEL_THRESHOLDS.find(([threshold]) => score >= threshold)?.[1] ?? "none"
  return {
    score,
    level,
    factors: factors.sort((left, right) => right.points - left.points),
  }
}

function vulnerabilityFactors(component: RiskSubject): RiskFactor[] {
  const { vulnerabilities } = component
  if (vulnerabilities.some((entry) => entry.malicious)) {
    return [
      {
        kind: "malware",
        label: "Reported as a malicious package",
        points: 100,
      },
    ]
  }
  if (vulnerabilities.length === 0) return []

  const worst = SEVERITY_ORDER.find((severity) =>
    vulnerabilities.some((entry) => entry.severity === severity),
  )!
  const additional = vulnerabilities.length - 1
  const factors: RiskFactor[] = [
    {
      kind: "vulnerability",
      label:
        additional === 0
          ? `1 known vulnerability, severity ${worst}`
          : `${vulnerabilities.length} known vulnerabilities, worst is ${worst}`,
      points: SEVERITY_POINTS[worst] + Math.min(additional * 3, 12),
    },
  ]
  if (vulnerabilities.some((entry) => entry.knownExploited)) {
    factors.push({
      kind: "exploited",
      label: "Actively exploited according to CISA",
      points: 25,
    })
  } else {
    const probability = Math.max(
      ...vulnerabilities.map((entry) => entry.exploitProbability ?? 0),
    )
    if (probability >= 0.1) {
      factors.push({
        kind: "exploit-likelihood",
        label: `${Math.round(probability * 100)}% chance of exploitation in the next 30 days`,
        points: 15,
      })
    }
  }
  return factors
}

function maintenanceFactors(component: RiskSubject, now: number): RiskFactor[] {
  const factors: RiskFactor[] = []
  if (component.deprecated) {
    factors.push({
      kind: "deprecated",
      label: "Deprecated by its maintainers",
      points: 20,
    })
  }
  if (component.latestPublishedAt) {
    const years =
      (now - Date.parse(component.latestPublishedAt)) / (365.25 * DAY)
    if (years >= 2) {
      factors.push({
        kind: "stale",
        label: `No release in ${Math.floor(years)} years`,
        points: years >= 5 ? 8 : 5,
      })
    }
  }
  const behind = majorsBehind(component.version, component.latestVersion)
  if (component.direct && behind > 0) {
    factors.push({
      kind: "outdated",
      label: `${behind} major version${behind === 1 ? "" : "s"} behind ${component.latestVersion}`,
      points: Math.min(3 + behind, 8),
    })
  }
  return factors
}

function supplyChainFactors(component: RiskSubject, now: number): RiskFactor[] {
  const factors: RiskFactor[] = []
  if (component.publishedAt) {
    const days = (now - Date.parse(component.publishedAt)) / DAY
    if (days < 7) {
      factors.push({
        kind: "fresh-release",
        label: `Published ${days < 1 ? "less than a day" : `${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"}`} ago`,
        points: 10,
      })
    }
  }
  if (component.hasInstallScript) {
    factors.push({
      kind: "install-script",
      label: "Runs a script during installation",
      points: 6,
    })
  }
  if (component.scope === "production" && component.metadataAvailable) {
    const points = {
      permissive: 0,
      "weak-copyleft": 4,
      "strong-copyleft": 20,
      "network-copyleft": 25,
      restricted: 25,
      unknown: 12,
    }[component.license.category]
    if (points > 0) {
      factors.push({
        kind: "license",
        label: component.license.expression
          ? `License needs review: ${component.license.expression}`
          : "No license declared",
        points,
      })
    }
  }
  if (component.weeklyDownloads !== null && component.weeklyDownloads < 1_000) {
    factors.push({
      kind: "low-adoption",
      label: `${component.weeklyDownloads.toLocaleString("en-US")} downloads last week`,
      points: 10,
    })
  }
  if (component.scorecard !== null && component.scorecard < 4) {
    factors.push({
      kind: "scorecard",
      label: `OpenSSF Scorecard ${component.scorecard.toFixed(1)} of 10`,
      points: 6,
    })
  }
  return factors
}

export function majorsBehind(current: string, latest: string | null): number {
  const currentVersion = semver.parse(current)
  const latestVersion = latest ? semver.parse(latest) : null
  if (!currentVersion || !latestVersion) return 0
  if (currentVersion.major === 0 && latestVersion.major === 0) return 0
  return Math.max(0, latestVersion.major - currentVersion.major)
}
