import type { SBOMReport } from "../types.js"
import { packageUrl } from "./identifiers.js"

const COLUMNS = [
  "item",
  "purl",
  "name",
  "version",
  "scope",
  "direct",
  "depth",
  "used_by",
  "license",
  "license_category",
  "supplier",
  "risk_level",
  "risk_score",
  "risk_factors",
  "vulnerabilities",
  "latest_version",
  "published_at",
  "weekly_downloads",
  "install_size_bytes",
  "deprecated",
  "integrity",
]

export function toCSV(report: SBOMReport): string {
  const rows = report.components.map((component) => [
    component.itemNumber,
    packageUrl(component.name, component.version),
    component.name,
    component.version,
    component.scope,
    component.direct,
    component.depth,
    component.dependents.length,
    component.license.expression,
    component.license.category,
    component.supplier?.name,
    component.risk.level,
    component.risk.score,
    component.risk.factors.map((factor) => factor.label).join("; "),
    component.vulnerabilities.map((entry) => entry.id).join(" "),
    component.latestVersion,
    component.publishedAt,
    component.weeklyDownloads,
    component.installSize,
    component.deprecated,
    component.integrity,
  ])
  return [COLUMNS, ...rows]
    .map((row) => row.map(escapeCell).join(","))
    .join("\r\n")
}

function escapeCell(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined) return ""
  const text = String(value)
  const guarded =
    typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(guarded)
    ? `"${guarded.replaceAll('"', '""')}"`
    : guarded
}
