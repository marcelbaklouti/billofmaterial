import { isSpdxExpression } from "../license.js"
import type { Component, SBOMReport } from "../types.js"
import { TOOL_NAME, TOOL_URL } from "../version.js"
import { packageUrl, parseIntegrity, tarballUrl } from "./identifiers.js"

const ROOT_REFERENCE = "SPDXRef-Project"

export function toSPDX(report: SBOMReport): Record<string, unknown> {
  const referenceById = new Map(
    report.components.map((component) => [
      component.id,
      `SPDXRef-Package-${component.itemNumber}-${`${component.name}-${component.version}`.replace(/[^A-Za-z0-9.-]+/g, "-")}`,
    ]),
  )
  const relationships: Array<Record<string, string>> = [
    {
      spdxElementId: "SPDXRef-DOCUMENT",
      relationshipType: "DESCRIBES",
      relatedSpdxElement: ROOT_REFERENCE,
    },
  ]
  const directKinds = new Map<string, "DEPENDS_ON" | "DEV_DEPENDENCY_OF">()
  for (const workspace of report.workspaces) {
    for (const dependency of workspace.dependencies) {
      if (!dependency.packageId || !referenceById.has(dependency.packageId))
        continue
      if (dependency.kind !== "devDependencies") {
        directKinds.set(dependency.packageId, "DEPENDS_ON")
      } else if (!directKinds.has(dependency.packageId)) {
        directKinds.set(dependency.packageId, "DEV_DEPENDENCY_OF")
      }
    }
  }
  for (const [id, kind] of directKinds) {
    const reference = referenceById.get(id)!
    relationships.push(
      kind === "DEPENDS_ON"
        ? {
            spdxElementId: ROOT_REFERENCE,
            relationshipType: kind,
            relatedSpdxElement: reference,
          }
        : {
            spdxElementId: reference,
            relationshipType: kind,
            relatedSpdxElement: ROOT_REFERENCE,
          },
    )
  }
  for (const component of report.components) {
    for (const dependency of component.dependencies) {
      const reference = referenceById.get(dependency)
      if (!reference) continue
      relationships.push({
        spdxElementId: referenceById.get(component.id)!,
        relationshipType: "DEPENDS_ON",
        relatedSpdxElement: reference,
      })
    }
  }

  return {
    spdxVersion: "SPDX-2.3",
    dataLicense: "CC0-1.0",
    SPDXID: "SPDXRef-DOCUMENT",
    name: `${report.project.name}${report.project.version ? `-${report.project.version}` : ""}`,
    documentNamespace: `${TOOL_URL}/spdx/${encodeURIComponent(report.project.name)}/${report.serialNumber.replace("urn:uuid:", "")}`,
    creationInfo: {
      created: report.generatedAt.replace(/\.\d+Z$/, "Z"),
      creators: [`Tool: ${TOOL_NAME}-${report.toolVersion}`],
    },
    packages: [
      {
        SPDXID: ROOT_REFERENCE,
        name: report.project.name,
        ...(report.project.version
          ? { versionInfo: report.project.version }
          : {}),
        downloadLocation: "NOASSERTION",
        filesAnalyzed: false,
        licenseConcluded: "NOASSERTION",
        licenseDeclared: licenseValue(report.project.license),
        copyrightText: "NOASSERTION",
        primaryPackagePurpose: "APPLICATION",
      },
      ...report.components.map((component) =>
        toPackage(component, referenceById.get(component.id)!),
      ),
    ],
    relationships,
  }
}

function licenseValue(expression: string | null): string {
  return expression && isSpdxExpression(expression) ? expression : "NOASSERTION"
}

function toPackage(
  component: Component,
  reference: string,
): Record<string, unknown> {
  const checksums = parseIntegrity(component.integrity).map(
    ({ algorithm, hex }) => ({
      algorithm: algorithm.toUpperCase(),
      checksumValue: hex,
    }),
  )
  if (
    component.shasum &&
    !checksums.some((entry) => entry.algorithm === "SHA1")
  ) {
    checksums.push({ algorithm: "SHA1", checksumValue: component.shasum })
  }
  return {
    SPDXID: reference,
    name: component.name,
    versionInfo: component.version,
    downloadLocation:
      component.origin === "npm"
        ? tarballUrl(component.name, component.version)
        : "NOASSERTION",
    filesAnalyzed: false,
    supplier: component.supplier
      ? `Person: ${component.supplier.name}`
      : "NOASSERTION",
    ...(component.homepage ? { homepage: component.homepage } : {}),
    licenseConcluded: "NOASSERTION",
    licenseDeclared: licenseValue(component.license.expression),
    copyrightText: "NOASSERTION",
    ...(component.description ? { summary: component.description } : {}),
    ...(checksums.length > 0 ? { checksums } : {}),
    externalRefs: [
      {
        referenceCategory: "PACKAGE-MANAGER",
        referenceType: "purl",
        referenceLocator: packageUrl(component.name, component.version),
      },
      ...component.vulnerabilities.map((vulnerability) => ({
        referenceCategory: "SECURITY",
        referenceType: "advisory",
        referenceLocator: vulnerability.url,
      })),
    ],
    primaryPackagePurpose: "LIBRARY",
  }
}
