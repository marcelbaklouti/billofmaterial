import {
  isCompoundLicense,
  isSpdxExpression,
  isSpdxIdentifier,
} from "../license.js"
import type { Component, SBOMReport, Severity } from "../types.js"
import { TOOL_NAME, TOOL_URL } from "../version.js"
import { packageUrl, parseIntegrity, tarballUrl } from "./identifiers.js"

const HASH_NAMES: Record<string, string> = {
  sha1: "SHA-1",
  sha256: "SHA-256",
  sha384: "SHA-384",
  sha512: "SHA-512",
}

const SEVERITY_NAMES: Record<Severity, string> = {
  critical: "critical",
  high: "high",
  moderate: "medium",
  low: "low",
  unknown: "unknown",
}

export function toCycloneDX(report: SBOMReport): Record<string, unknown> {
  const rootReference = "project"
  const isMonorepo = report.workspaces.length > 1
  const referenceById = new Map(
    report.components.map((component) => [
      component.id,
      packageUrl(component.name, component.version),
    ]),
  )
  const references = (ids: Array<string | null>) => [
    ...new Set(
      ids.flatMap((id) => {
        const reference = id ? referenceById.get(id) : undefined
        return reference ? [reference] : []
      }),
    ),
  ]
  const workspaceReference = (path: string) =>
    path === "." || !isMonorepo ? rootReference : `workspace:${path}`
  const members = isMonorepo
    ? report.workspaces.filter((workspace) => workspace.path !== ".")
    : []

  return {
    $schema: "http://cyclonedx.org/schema/bom-1.6.schema.json",
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    serialNumber: report.serialNumber,
    version: 1,
    metadata: {
      timestamp: report.generatedAt,
      lifecycles: [
        {
          phase:
            report.project.resolution === "lockfile" ? "pre-build" : "design",
        },
      ],
      tools: {
        components: [
          {
            type: "application",
            name: TOOL_NAME,
            version: report.toolVersion,
            externalReferences: [{ type: "website", url: TOOL_URL }],
          },
        ],
      },
      component: {
        type: "application",
        "bom-ref": rootReference,
        name: report.project.name,
        ...(report.project.version ? { version: report.project.version } : {}),
        ...licenseField(report.project.license),
      },
    },
    components: [
      ...members.map((workspace) => ({
        type: "application",
        "bom-ref": workspaceReference(workspace.path),
        name: workspace.name,
        ...(workspace.version ? { version: workspace.version } : {}),
      })),
      ...report.components.map(toComponent),
    ],
    dependencies: [
      ...report.workspaces.map((workspace) => {
        const memberReferences =
          workspace.path === "."
            ? members.map((member) => workspaceReference(member.path))
            : []
        return {
          ref: workspaceReference(workspace.path),
          dependsOn: [
            ...memberReferences,
            ...references(
              workspace.dependencies.map((dependency) => dependency.packageId),
            ),
          ],
        }
      }),
      ...report.components.map((component) => ({
        ref: referenceById.get(component.id)!,
        dependsOn: references(component.dependencies),
      })),
    ],
    compositions: [
      {
        aggregate: report.knownUnknowns.length > 0 ? "incomplete" : "complete",
        dependencies: [rootReference],
      },
    ],
    vulnerabilities: toVulnerabilities(report, referenceById),
  }
}

function licenseField(expression: string | null): Record<string, unknown> {
  if (!expression) return {}
  if (isSpdxIdentifier(expression)) {
    return { licenses: [{ license: { id: expression } }] }
  }
  return isCompoundLicense(expression) && isSpdxExpression(expression)
    ? { licenses: [{ expression }] }
    : { licenses: [{ license: { name: expression } }] }
}

function toComponent(component: Component): Record<string, unknown> {
  const reference = packageUrl(component.name, component.version)
  const hashes = parseIntegrity(component.integrity).map(
    ({ algorithm, hex }) => ({
      alg: HASH_NAMES[algorithm]!,
      content: hex,
    }),
  )
  if (component.shasum && !hashes.some((hash) => hash.alg === "SHA-1")) {
    hashes.push({ alg: "SHA-1", content: component.shasum })
  }
  const externalReferences = [
    ...(component.homepage
      ? [{ type: "website", url: component.homepage }]
      : []),
    ...(component.repository
      ? [{ type: "vcs", url: component.repository }]
      : []),
    ...(component.origin === "npm"
      ? [
          {
            type: "distribution",
            url: tarballUrl(component.name, component.version),
          },
        ]
      : []),
  ]
  const [group, baseName] = component.name.startsWith("@")
    ? (component.name.split("/") as [string, string])
    : [null, component.name]
  return {
    type: "library",
    "bom-ref": reference,
    ...(group ? { group } : {}),
    name: baseName,
    version: component.version,
    purl: reference,
    scope: component.scope === "production" ? "required" : "excluded",
    ...(component.description ? { description: component.description } : {}),
    ...licenseField(component.license.expression),
    ...(component.supplier
      ? {
          supplier: {
            name: component.supplier.name,
            ...(component.supplier.url
              ? { url: [component.supplier.url] }
              : {}),
          },
        }
      : {}),
    ...(hashes.length > 0 ? { hashes } : {}),
    ...(externalReferences.length > 0 ? { externalReferences } : {}),
    properties: [
      ...(component.scope === "development"
        ? [{ name: "cdx:npm:package:development", value: "true" }]
        : []),
      { name: "billofmaterial:risk:level", value: component.risk.level },
      {
        name: "billofmaterial:risk:score",
        value: String(component.risk.score),
      },
      ...(component.deprecated
        ? [{ name: "billofmaterial:deprecated", value: component.deprecated }]
        : []),
    ],
  }
}

function toVulnerabilities(
  report: SBOMReport,
  referenceById: Map<string, string>,
): Array<Record<string, unknown>> {
  const merged = new Map<
    string,
    Record<string, unknown> & { affects: unknown[] }
  >()
  for (const component of report.components) {
    for (const vulnerability of component.vulnerabilities) {
      const affected = {
        ref: referenceById.get(component.id)!,
        versions: [{ version: component.version, status: "affected" }],
      }
      const existing = merged.get(vulnerability.id)
      if (existing) {
        existing.affects.push(affected)
        continue
      }
      const cwes = vulnerability.cweIds.flatMap((cwe) => {
        const number = Number.parseInt(cwe.replace(/^CWE-/, ""), 10)
        return Number.isNaN(number) ? [] : [number]
      })
      merged.set(vulnerability.id, {
        "bom-ref": `vulnerability:${vulnerability.id}`,
        id: vulnerability.id,
        source: {
          name: "OSV",
          url: `https://osv.dev/vulnerability/${vulnerability.id}`,
        },
        ratings: [
          {
            severity: SEVERITY_NAMES[vulnerability.severity],
            ...(vulnerability.cvssScore !== null
              ? { score: vulnerability.cvssScore }
              : {}),
            ...(vulnerability.cvssVector
              ? {
                  vector: vulnerability.cvssVector,
                  method: cvssMethod(vulnerability.cvssVector),
                }
              : {}),
          },
        ],
        ...(cwes.length > 0 ? { cwes } : {}),
        description: vulnerability.summary,
        ...(vulnerability.fixedIn
          ? { recommendation: `Upgrade to ${vulnerability.fixedIn} or later` }
          : {}),
        advisories: [{ url: vulnerability.url }],
        ...(vulnerability.publishedAt
          ? { published: vulnerability.publishedAt }
          : {}),
        analysis: { state: "in_triage" },
        affects: [affected],
      })
    }
  }
  return [...merged.values()]
}

function cvssMethod(vector: string): string {
  if (vector.startsWith("CVSS:4")) return "CVSSv4"
  if (vector.startsWith("CVSS:3.1")) return "CVSSv31"
  if (vector.startsWith("CVSS:3")) return "CVSSv3"
  return "CVSSv2"
}
