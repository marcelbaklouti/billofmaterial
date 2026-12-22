import { compareSeverity, SEVERITY_ORDER } from "./cvss.js"
import { majorsBehind } from "./risk.js"
import type {
  Component,
  EvidenceCheck,
  KnownUnknown,
  LicenseCategory,
  ReportSummary,
  RiskLevel,
  Severity,
  SourceStatus,
} from "./types.js"

export function summarize(components: Component[]): ReportSummary {
  const riskLevels: Record<RiskLevel, number> = {
    none: 0,
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  }
  const licenseCategories: Record<LicenseCategory, number> = {
    permissive: 0,
    "weak-copyleft": 0,
    "strong-copyleft": 0,
    "network-copyleft": 0,
    restricted: 0,
    unknown: 0,
  }
  const severities: Record<Severity, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
    unknown: 0,
  }
  let total = 0
  let installSize = 0
  let measured = 0
  for (const component of components) {
    riskLevels[component.risk.level] += 1
    licenseCategories[component.license.category] += 1
    if (component.installSize !== null) {
      installSize += component.installSize
      measured += 1
    }
    for (const vulnerability of component.vulnerabilities) {
      severities[vulnerability.severity] += 1
      total += 1
    }
  }
  const count = (predicate: (component: Component) => boolean) =>
    components.filter(predicate).length
  return {
    totalComponents: components.length,
    directComponents: count((entry) => entry.direct),
    transitiveComponents: count((entry) => !entry.direct),
    productionComponents: count((entry) => entry.scope === "production"),
    developmentComponents: count((entry) => entry.scope === "development"),
    maximumDepth: components.reduce(
      (deepest, entry) => Math.max(deepest, entry.depth),
      0,
    ),
    installSize,
    installSizeCoverage:
      components.length === 0 ? 0 : measured / components.length,
    riskLevels,
    vulnerabilities: {
      ...severities,
      total,
      componentsAffected: count((entry) => entry.vulnerabilities.length > 0),
    },
    licenseCategories,
    deprecated: count((entry) => entry.deprecated !== null),
    outdatedDirect: count(
      (entry) =>
        entry.direct && majorsBehind(entry.version, entry.latestVersion) > 0,
    ),
    installScripts: count((entry) => entry.hasInstallScript),
  }
}

export interface EvidenceInput {
  components: Component[]
  knownUnknowns: KnownUnknown[]
  sources: SourceStatus[]
  resolution: "lockfile" | "registry"
  lockfileName: string | null
}

export function collectEvidence(input: EvidenceInput): EvidenceCheck[] {
  return [
    inventoryCheck(input),
    resolutionCheck(input),
    vulnerabilityCheck(input),
    integrityCheck(input),
    supplierCheck(input),
    licenseCheck(input),
  ]
}

function plural(
  count: number,
  singular: string,
  multiple = `${singular}s`,
): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : multiple}`
}

function inventoryCheck({
  components,
  knownUnknowns,
}: EvidenceInput): EvidenceCheck {
  const transitive = components.filter((entry) => !entry.direct).length
  return {
    id: "inventory",
    title: "Every component is listed",
    references: [
      "CISA SBOM minimum elements: component name, version, identifiers, dependency relationships",
      "EU Cyber Resilience Act, Annex I Part II (1)",
      "ISO/IEC 27001:2022 A.5.9",
    ],
    status: knownUnknowns.length > 0 ? "attention" : "pass",
    findings: [
      `${plural(components.length, "component")} listed, including ${transitive.toLocaleString("en-US")} transitive`,
      knownUnknowns.length > 0
        ? `${plural(knownUnknowns.length, "component")} could not be identified and ${knownUnknowns.length === 1 ? "is" : "are"} declared as known unknowns`
        : "No unidentified components",
    ],
  }
}

function resolutionCheck({
  resolution,
  lockfileName,
}: EvidenceInput): EvidenceCheck {
  const locked = resolution === "lockfile"
  return {
    id: "resolution",
    title: "Versions match what is installed",
    references: [
      "CISA SBOM minimum elements: component version, generation context",
    ],
    status: locked ? "pass" : "attention",
    findings: [
      locked
        ? `Exact versions read from ${lockfileName}`
        : "No lockfile was provided. Versions were resolved from the npm registry and can differ from your installation",
    ],
  }
}

function vulnerabilityCheck({
  components,
  sources,
}: EvidenceInput): EvidenceCheck {
  const osv = sources.find((source) => source.name === "osv")
  const affected = components.filter(
    (entry) => entry.vulnerabilities.length > 0,
  )
  const all = affected
    .flatMap((entry) => entry.vulnerabilities)
    .sort((left, right) => compareSeverity(left.severity, right.severity))
  const serious = all.filter(
    (entry) => entry.severity === "critical" || entry.severity === "high",
  ).length
  const findings: string[] = []
  if (osv?.state === "unavailable") {
    findings.push(
      "The OSV vulnerability database did not respond, so nothing was checked",
    )
  } else {
    if (osv?.state === "partial") {
      findings.push(
        `${plural(osv.failed, "component")} could not be checked against OSV`,
      )
    }
    findings.push(
      all.length === 0
        ? "No known vulnerabilities in the checked components"
        : `${plural(all.length, "known vulnerability", "known vulnerabilities")} in ${plural(affected.length, "component")}`,
    )
    for (const severity of SEVERITY_ORDER) {
      const count = all.filter((entry) => entry.severity === severity).length
      if (count > 0) findings.push(`${count} ${severity}`)
    }
  }
  return {
    id: "vulnerabilities",
    title: "No serious vulnerability is open",
    references: [
      "ISO/IEC 27001:2022 A.8.8",
      "EU Cyber Resilience Act, Annex I Part II (2)",
    ],
    status:
      osv?.state === "unavailable" || serious > 0
        ? "fail"
        : all.length > 0 || osv?.state === "partial"
          ? "attention"
          : "pass",
    findings,
  }
}

function integrityCheck({ components }: EvidenceInput): EvidenceCheck {
  const missing = components.filter(
    (entry) => !entry.integrity && !entry.shasum,
  ).length
  const attested = components.filter((entry) => entry.hasProvenance).length
  return {
    id: "integrity",
    title: "Components carry a cryptographic hash",
    references: [
      "CISA SBOM minimum elements: component hash",
      "ISO/IEC 27001:2022 A.5.21",
    ],
    status: missing === 0 ? "pass" : "attention",
    findings: [
      missing === 0
        ? "Every component has a hash"
        : `${plural(missing, "component")} without a hash`,
      `${plural(attested, "component")} published with build provenance`,
    ],
  }
}

function supplierCheck({ components }: EvidenceInput): EvidenceCheck {
  const missing = components.filter((entry) => !entry.supplier).length
  const deprecated = components.filter((entry) => entry.deprecated).length
  return {
    id: "suppliers",
    title: "Suppliers are known and active",
    references: [
      "CISA SBOM minimum elements: software producer",
      "ISO/IEC 27001:2022 A.5.19 and A.5.21",
    ],
    status: missing === 0 && deprecated === 0 ? "pass" : "attention",
    findings: [
      missing === 0
        ? "Every component names its supplier"
        : `${plural(missing, "component")} without a named supplier`,
      deprecated === 0
        ? "No deprecated components"
        : `${plural(deprecated, "deprecated component")} in use`,
    ],
  }
}

function licenseCheck({ components }: EvidenceInput): EvidenceCheck {
  const production = components.filter((entry) => entry.scope === "production")
  const count = (...categories: LicenseCategory[]) =>
    production.filter((entry) => categories.includes(entry.license.category))
      .length
  const copyleft = count("strong-copyleft", "network-copyleft")
  const restricted = count("restricted")
  const unknown = count("unknown")
  const findings: string[] = []
  if (copyleft > 0)
    findings.push(
      `${plural(copyleft, "production component")} under strong or network copyleft`,
    )
  if (restricted > 0)
    findings.push(
      `${plural(restricted, "production component")} with restricted use`,
    )
  if (unknown > 0)
    findings.push(
      `${plural(unknown, "production component")} without a recognised license`,
    )
  if (findings.length === 0)
    findings.push(
      "Every production component has a permissive or weak copyleft license",
    )
  return {
    id: "licenses",
    title: "Licenses are known and compatible",
    references: [
      "CISA SBOM minimum elements: license",
      "ISO/IEC 27001:2022 A.5.32",
    ],
    status: copyleft + restricted + unknown > 0 ? "attention" : "pass",
    findings,
  }
}
