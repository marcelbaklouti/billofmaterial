import { asRecord, asString, asStringRecord } from "../lockfiles/shared.js"
import type { Supplier } from "../types.js"
import { DAY, HOUR, type FetchOutcome, type HttpClient } from "./http.js"

const REGISTRY_URL = "https://registry.npmjs.org"

export interface VersionManifest {
  dependencies: Record<string, string>
  optionalDependencies: Record<string, string>
  requiredPeers: Record<string, string>
  hasInstallScript: boolean
  integrity: string | null
}

export interface Packument {
  tags: Record<string, string>
  versions: Record<string, VersionManifest>
}

export interface PackageMetadata {
  description: string | null
  license: string | null
  homepage: string | null
  repository: string | null
  supplier: Supplier | null
  integrity: string | null
  shasum: string | null
  installSize: number | null
  deprecated: string | null
  hasInstallScript: boolean
  hasProvenance: boolean
  requirements: Record<string, string>
}

function packagePath(name: string): string {
  return name.startsWith("@")
    ? `@${encodeURIComponent(name.slice(1))}`
    : encodeURIComponent(name)
}

export function fetchPackument(
  http: HttpClient,
  name: string,
): Promise<FetchOutcome<Packument>> {
  return http.json(
    `${REGISTRY_URL}/${packagePath(name)}`,
    {
      headers: { accept: "application/vnd.npm.install-v1+json" },
      cacheFor: HOUR,
    },
    (value) => {
      const document = asRecord(value)
      return {
        tags: asStringRecord(document["dist-tags"]),
        versions: Object.fromEntries(
          Object.entries(asRecord(document.versions)).map(([version, raw]) => {
            const entry = asRecord(raw)
            const optional = asStringRecord(entry.optionalDependencies)
            const peerMetadata = asRecord(entry.peerDependenciesMeta)
            return [
              version,
              {
                dependencies: Object.fromEntries(
                  Object.entries(asStringRecord(entry.dependencies)).filter(
                    ([dependency]) => !(dependency in optional),
                  ),
                ),
                optionalDependencies: optional,
                requiredPeers: Object.fromEntries(
                  Object.entries(asStringRecord(entry.peerDependencies)).filter(
                    ([peer]) => asRecord(peerMetadata[peer]).optional !== true,
                  ),
                ),
                hasInstallScript: entry.hasInstallScript === true,
                integrity: asString(asRecord(entry.dist).integrity),
              },
            ]
          }),
        ),
      }
    },
  )
}

export function fetchPackageMetadata(
  http: HttpClient,
  name: string,
  version: string,
): Promise<FetchOutcome<PackageMetadata>> {
  return http.json(
    `${REGISTRY_URL}/${packagePath(name)}/${encodeURIComponent(version)}`,
    { cacheFor: DAY },
    (value) => {
      const document = asRecord(value)
      const distribution = asRecord(document.dist)
      const scripts = asStringRecord(document.scripts)
      return {
        description: asString(document.description),
        license: readLicense(document),
        homepage: readWebUrl(asString(document.homepage)),
        repository: readRepository(document.repository),
        supplier: readSupplier(document),
        integrity: asString(distribution.integrity),
        shasum: asString(distribution.shasum),
        installSize:
          typeof distribution.unpackedSize === "number"
            ? distribution.unpackedSize
            : null,
        deprecated:
          typeof document.deprecated === "string"
            ? document.deprecated || null
            : document.deprecated === true
              ? "Deprecated by its maintainers"
              : null,
        hasInstallScript: ["preinstall", "install", "postinstall"].some(
          (script) => Boolean(scripts[script]),
        ),
        hasProvenance:
          Object.keys(asRecord(asRecord(distribution.attestations).provenance))
            .length > 0,
        requirements: {
          ...asStringRecord(document.peerDependencies),
          ...asStringRecord(document.optionalDependencies),
          ...asStringRecord(document.dependencies),
        },
      }
    },
  )
}

function readLicense(document: Record<string, unknown>): string | null {
  const direct = document.license ?? document.licenses
  if (typeof direct === "string") return direct.trim() || null
  const list = Array.isArray(direct) ? direct : [direct]
  const names = list.flatMap((entry) => {
    const name =
      asString(entry) ??
      asString(asRecord(entry).type) ??
      asString(asRecord(entry).name)
    return name ? [name] : []
  })
  if (names.length === 0) return null
  return names.length === 1 ? names[0]! : `(${names.join(" OR ")})`
}

function readSupplier(document: Record<string, unknown>): Supplier | null {
  const maintainers = Array.isArray(document.maintainers)
    ? document.maintainers
    : []
  for (const candidate of [
    document.author,
    document._npmUser,
    maintainers[0],
  ]) {
    if (typeof candidate === "string" && candidate.trim()) {
      const url = /\((https?:[^)]+)\)/.exec(candidate)?.[1] ?? null
      const name = candidate.replace(/<[^>]*>|\([^)]*\)/g, "").trim()
      if (name) return { name, url }
    }
    const name = asString(asRecord(candidate).name)
    if (name) {
      return { name, url: readWebUrl(asString(asRecord(candidate).url)) }
    }
  }
  return null
}

function readRepository(value: unknown): string | null {
  const raw = asString(value) ?? asString(asRecord(value).url)
  if (!raw) return null
  const shorthand = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw)
  if (shorthand) return `https://github.com/${shorthand[1]}`
  return readWebUrl(
    raw
      .replace(/^git\+/, "")
      .replace(/^git:\/\//, "https://")
      .replace(/^(?:ssh:\/\/)?git@([^:/]+)[:/]/, "https://$1/")
      .replace(/\.git(#.*)?$/, ""),
  )
}

export function readWebUrl(value: string | null): string | null {
  if (!value || !URL.canParse(value)) return null
  const url = new URL(value)
  return url.protocol === "https:" || url.protocol === "http:" ? url.href : null
}
