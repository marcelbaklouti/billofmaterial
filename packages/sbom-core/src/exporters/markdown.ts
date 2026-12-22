import type { Component, RemediationStep, SBOMReport } from "../types.js"
import { formatBytes } from "../format.js"
import { TOOL_URL } from "../version.js"

export function toMarkdown(report: SBOMReport): string {
  const { project, summary } = report
  const lines: string[] = [
    `# Software Bill of Materials: ${escapeText(project.name)}`,
    "",
    `Generated ${report.generatedAt.slice(0, 16).replace("T", " ")} UTC with [Bill of Material](${TOOL_URL}) ${report.toolVersion}.`,
    project.resolution === "lockfile"
      ? `Versions come from \`${project.lockfileName}\`.`
      : "No lockfile was provided, so versions were resolved from the npm registry and can differ from an installation.",
    "",
    "## Summary",
    "",
    "| | |",
    "| --- | --- |",
    `| Components | ${summary.totalComponents} (${summary.directComponents} direct, ${summary.transitiveComponents} transitive) |`,
    `| Production / development | ${summary.productionComponents} / ${summary.developmentComponents} |`,
    `| Known vulnerabilities | ${describeVulnerabilities(report)} |`,
    `| Risk | ${summary.riskLevels.critical} critical, ${summary.riskLevels.high} high, ${summary.riskLevels.medium} medium |`,
    `| Deprecated | ${summary.deprecated} |`,
    `| Install size | ${formatBytes(summary.installSize)} |`,
    "",
  ]

  const incomplete = report.sources.filter(
    (source) => source.state === "partial" || source.state === "unavailable",
  )
  if (incomplete.length > 0) {
    lines.push(
      `> Some data sources did not answer completely: ${incomplete.map((source) => source.name).join(", ")}. Run the analysis again before relying on this report.`,
      "",
    )
  }

  if (report.remediation.steps.length > 0) {
    lines.push(
      "## What to fix",
      "",
      "| Package | Installed | Target | Action | Risk | Resolves |",
      "| --- | --- | --- | --- | --- | --- |",
      ...report.remediation.steps.map(remediationRow),
      "",
    )
    if (report.remediation.commands.length > 0) {
      lines.push("```bash", ...report.remediation.commands, "```", "")
    }
    if (report.remediation.overrides) {
      const { file, snippet, command, note } = report.remediation.overrides
      lines.push(
        `Add to \`${file}\`:`,
        "",
        file.endsWith(".json") ? "```json" : "```yaml",
        snippet,
        "```",
        "",
        `Then run \`${command}\`.${note ? ` ${note}` : ""}`,
        "",
      )
    }
  }

  lines.push("## Components", "", ...componentTable(report.components), "")

  if (report.knownUnknowns.length > 0) {
    lines.push(
      "## Known unknowns",
      "",
      "| Package | Version | Reason |",
      "| --- | --- | --- |",
      ...report.knownUnknowns.map(
        (entry) =>
          `| ${escapeText(entry.name)} | ${escapeText(entry.version)} | ${escapeText(entry.reason)} |`,
      ),
      "",
    )
  }

  lines.push(
    "## Audit evidence",
    "",
    "These checks support an audit. They are not a certification.",
    "",
    "| Check | Status | Findings | References |",
    "| --- | --- | --- | --- |",
    ...report.evidence.map(
      (check) =>
        `| ${check.title} | ${check.status} | ${check.findings.map(escapeText).join("<br>")} | ${check.references.join("<br>")} |`,
    ),
    "",
  )
  return lines.join("\n")
}

function describeVulnerabilities({ summary }: SBOMReport): string {
  const { vulnerabilities } = summary
  if (vulnerabilities.total === 0) return "None found"
  return `${vulnerabilities.total} in ${vulnerabilities.componentsAffected} components (${vulnerabilities.critical} critical, ${vulnerabilities.high} high, ${vulnerabilities.moderate} moderate, ${vulnerabilities.low} low)`
}

function remediationRow(step: RemediationStep): string {
  return `| ${escapeText(step.name)} | ${step.fromVersion} | ${step.toVersion ?? "none"} | ${step.action} | ${step.level} | ${step.resolves.map(escapeText).join("<br>") || "none"} |`
}

function componentTable(components: Component[]): string[] {
  return [
    "| Item | Package | Version | Scope | License | Risk | Vulnerabilities |",
    "| ---: | --- | --- | --- | --- | --- | ---: |",
    ...components.map(
      (component) =>
        `| ${component.itemNumber} | [${escapeText(component.name)}](https://www.npmjs.com/package/${encodeURI(component.name)}) | ${escapeText(component.version)} | ${component.direct ? "direct" : "transitive"} ${component.scope} | ${escapeText(component.license.expression ?? "unknown")} | ${component.risk.level} | ${component.vulnerabilities.length} |`,
    ),
  ]
}

function escapeText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[\\`*_[\]|]/g, "\\$&")
    .replace(/\s+/g, " ")
}
