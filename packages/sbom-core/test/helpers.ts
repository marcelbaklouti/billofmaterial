import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import type { SourceFile } from "../src/index.js"

const TEST_DIRECTORY = import.meta.dirname

export function readFixture(name: string): SourceFile[] {
  const directory = join(TEST_DIRECTORY, "fixtures", name)
  return readdirSync(directory).map((file) => ({
    path: file.replace(/\.fixture$/, ""),
    content: readFileSync(join(directory, file), "utf8"),
  }))
}

export function readSchema(name: string): object {
  return JSON.parse(
    readFileSync(join(TEST_DIRECTORY, "schemas", name), "utf8"),
  ) as object
}

export function manifest(path: string, content: object): SourceFile {
  return { path, content: JSON.stringify(content) }
}

export interface FakePackage {
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  license?: string
  deprecated?: string
  scripts?: Record<string, string>
}

export interface FakeAdvisory {
  id: string
  name: string
  introduced: string
  fixed?: string
  severity?: string
  vector?: string
  aliases?: string[]
}

export interface FakeNetwork {
  packages: Record<string, Record<string, FakePackage>>
  advisories?: FakeAdvisory[]
  offline?: string[]
}

export function createFakeFetch(network: FakeNetwork): typeof fetch {
  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status })
  const compare = (left: string, right: string) =>
    left.localeCompare(right, "en", { numeric: true })
  const affects = (advisory: FakeAdvisory, name: string, version: string) =>
    advisory.name === name &&
    compare(version, advisory.introduced) >= 0 &&
    (!advisory.fixed || compare(version, advisory.fixed) < 0)

  return async (input, init) => {
    const url = new URL(String(input))
    if (network.offline?.includes(url.hostname)) return respond({}, 400)

    if (url.hostname === "registry.npmjs.org") {
      const segments = url.pathname.slice(1).split("/").map(decodeURIComponent)
      const versions = network.packages[segments[0]!]
      if (!versions) return respond({}, 404)
      if (segments[1]) {
        const details = versions[segments[1]]
        if (!details) return respond({}, 404)
        return respond({
          name: segments[0],
          version: segments[1],
          license: "MIT",
          author: { name: "Test Author" },
          dist: { shasum: "a".repeat(40), unpackedSize: 1000 },
          ...details,
        })
      }
      return respond({
        "dist-tags": { latest: Object.keys(versions).sort(compare).at(-1) },
        versions: Object.fromEntries(
          Object.entries(versions).map(([version, details]) => [
            version,
            { ...details, dist: {} },
          ]),
        ),
      })
    }

    if (url.hostname === "api.deps.dev") {
      const name = decodeURIComponent(url.pathname.split("/").at(-1)!)
      const versions = Object.keys(network.packages[name] ?? {}).sort(compare)
      return respond({
        versions: versions.map((version) => ({
          versionKey: { version },
          publishedAt: new Date(Date.now() - 90 * 86_400_000).toISOString(),
          isDefault: version === versions.at(-1),
          isDeprecated: Boolean(network.packages[name]?.[version]?.deprecated),
        })),
      })
    }

    if (url.hostname === "api.osv.dev") {
      const advisories = network.advisories ?? []
      if (url.pathname.endsWith("/querybatch")) {
        const { queries } = JSON.parse(String(init?.body)) as {
          queries: Array<{ package: { name: string }; version: string }>
        }
        return respond({
          results: queries.map((query) => {
            const found = advisories.filter((advisory) =>
              affects(advisory, query.package.name, query.version),
            )
            return found.length > 0
              ? { vulns: found.map(({ id }) => ({ id })) }
              : {}
          }),
        })
      }
      const id = url.pathname.split("/").at(-1)
      const advisory = advisories.find((entry) => entry.id === id)
      if (!advisory) return respond({}, 404)
      return respond({
        id: advisory.id,
        aliases: advisory.aliases ?? [],
        summary: `Problem in ${advisory.name}`,
        severity: advisory.vector
          ? [{ type: "CVSS_V3", score: advisory.vector }]
          : [],
        database_specific: { severity: advisory.severity },
        affected: [
          {
            package: { name: advisory.name, ecosystem: "npm" },
            ranges: [
              {
                type: "SEMVER",
                events: [
                  { introduced: advisory.introduced },
                  ...(advisory.fixed ? [{ fixed: advisory.fixed }] : []),
                ],
              },
            ],
          },
        ],
      })
    }

    if (url.hostname === "api.npmjs.org") {
      const names = url.pathname.split("/last-week/")[1]!.split(",")
      return respond(
        names.length === 1
          ? { downloads: 5_000_000 }
          : Object.fromEntries(
              names.map((name) => [name, { downloads: 5_000_000 }]),
            ),
      )
    }
    if (url.hostname === "api.first.org") return respond({ data: [] })
    if (url.hostname === "www.cisa.gov") return respond({ vulnerabilities: [] })
    return respond({}, 404)
  }
}
