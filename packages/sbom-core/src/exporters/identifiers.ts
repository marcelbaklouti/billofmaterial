import type { SBOMReport } from "../types.js"

export function packageUrl(name: string, version: string | null): string {
  const path = name
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")
  return `pkg:npm/${path}${version ? `@${encodeURIComponent(version)}` : ""}`
}

export function parseIntegrity(
  integrity: string | null,
): Array<{ algorithm: string; hex: string }> {
  if (!integrity) return []
  return integrity.split(/\s+/).flatMap((entry) => {
    const match = /^(sha1|sha256|sha384|sha512)-([A-Za-z0-9+/=]+)/.exec(entry)
    if (!match) return []
    const binary = atob(match[2]!)
    let hex = ""
    for (let index = 0; index < binary.length; index += 1) {
      hex += binary.charCodeAt(index).toString(16).padStart(2, "0")
    }
    return [{ algorithm: match[1]!, hex }]
  })
}

export function tarballUrl(name: string, version: string): string {
  const baseName = name.slice(name.lastIndexOf("/") + 1)
  return `https://registry.npmjs.org/${name}/-/${baseName}-${version}.tgz`
}

export function reportFileName(report: SBOMReport): string {
  return (
    report.project.name.replace(/^@/, "").replace(/[^\w.-]+/g, "-") || "project"
  )
}
