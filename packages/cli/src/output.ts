import {
  compareRisk,
  formatBytes,
  RISK_LEVELS,
  type RemediationAction,
  type RiskLevel,
  type SBOMReport,
} from "@billofmaterial/sbom-core"
import chalk from "chalk"

const LEVEL_COLORS: Record<RiskLevel, (text: string) => string> = {
  critical: chalk.bgRed.white,
  high: chalk.red,
  medium: chalk.yellow,
  low: chalk.cyan,
  none: chalk.green,
}

const ACTION_LABELS: Record<RemediationAction, string> = {
  upgrade: "upgrade",
  covered: "covered",
  refresh: "update lockfile",
  override: "override",
  replace: "replace",
  remove: "remove now",
  monitor: "no fix yet",
}

const SOURCE_LABELS: Record<string, string> = {
  osv: "OSV vulnerability database",
  npm: "npm registry",
  depsdev: "deps.dev release history",
  downloads: "npm download counts",
  epss: "EPSS exploit likelihood",
  kev: "CISA known exploited vulnerabilities",
}

export function renderReport(report: SBOMReport): string {
  const { summary, remediation } = report
  const lines = [
    "",
    chalk.bold(
      `${report.project.name}: ${summary.totalComponents} components, ${summary.directComponents} direct`,
    ),
    `${summary.productionComponents} production, ${summary.developmentComponents} development, ${formatBytes(summary.installSize)} installed`,
    RISK_LEVELS.map((level) =>
      LEVEL_COLORS[level](`${summary.riskLevels[level]} ${level}`),
    ).join("  "),
  ]

  const incomplete = report.sources.filter(
    (source) => source.state === "partial" || source.state === "unavailable",
  )
  for (const source of incomplete) {
    lines.push(
      chalk.yellow(
        `Incomplete data: ${SOURCE_LABELS[source.name]} (${source.failed} of ${source.requested} lookups failed)`,
      ),
    )
  }
  if (report.project.resolution === "registry") {
    lines.push(
      chalk.yellow(
        "No lockfile found. Versions were resolved from the npm registry and can differ from your installation.",
      ),
    )
  }

  const steps = remediation.steps.filter((step) => step.action !== "covered")
  if (steps.length > 0) {
    lines.push("", chalk.bold("What to fix"))
    for (const step of steps) {
      const target = step.toVersion ? ` to ${step.toVersion}` : ""
      const extra =
        step.covers.length > 0
          ? chalk.dim(` also clears ${step.covers.length} more`)
          : ""
      lines.push(
        `  ${LEVEL_COLORS[step.level](step.level.padEnd(8))} ${step.name} ${chalk.dim(step.fromVersion)}  ${ACTION_LABELS[step.action]}${target}${step.change === "major" ? chalk.yellow(" (major)") : ""}${extra}`,
      )
    }
    if (remediation.commands.length > 0) {
      lines.push("", ...remediation.commands.map((command) => `  ${command}`))
    }
    if (remediation.overrides) {
      lines.push(
        "",
        `  Add to ${remediation.overrides.file}:`,
        ...remediation.overrides.snippet
          .split("\n")
          .map((line) => `    ${line}`),
        "",
        `  Then run ${remediation.overrides.command}`,
      )
    }
  }
  return lines.join("\n")
}

export function worstLevel(report: SBOMReport): RiskLevel {
  return (
    report.components
      .map((component) => component.risk.level)
      .sort(compareRisk)[0] ?? "none"
  )
}
