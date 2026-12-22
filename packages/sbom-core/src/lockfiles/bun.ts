import { ProjectError } from "../errors.js"
import {
  GraphBuilder,
  manifestDependencies,
  originFromUrl,
  splitPackageId,
} from "../graph.js"
import type { PackageManifest, Workspace } from "../types.js"
import {
  asRecord,
  asString,
  asStringRecord,
  ROOT_PATH,
  type LockfileInput,
  type LockfileResult,
} from "./shared.js"

export function parseBunLockfile(input: LockfileInput): LockfileResult {
  let document: Record<string, unknown>
  try {
    document = asRecord(JSON.parse(removeTrailingCommas(input.content)))
  } catch {
    throw new ProjectError(
      "invalid-lockfile",
      "bun.lock could not be read. Run bun install to regenerate it.",
    )
  }

  const builder = new GraphBuilder()
  const entries = asRecord(document.packages)
  const idByKey = new Map<string, string | null>()
  const requirementsByKey = new Map<string, string[]>()

  for (const [key, raw] of Object.entries(entries)) {
    if (!Array.isArray(raw)) continue
    const { name, version } = splitPackageId(String(raw[0]))
    if (/^(workspace|link):/.test(version)) {
      idByKey.set(key, null)
      continue
    }
    const details = asRecord(
      raw.find((value) => value && typeof value === "object"),
    )
    const registry = typeof raw[1] === "string" ? raw[1] : null
    const integrity = raw.find(
      (value): value is string =>
        typeof value === "string" && /^sha\d+-/.test(value),
    )
    const isRegistryVersion = /^\d/.test(version)
    idByKey.set(
      key,
      builder.add({
        name,
        version,
        origin: isRegistryVersion
          ? registry && /^https?:/.test(registry)
            ? originFromUrl(registry)
            : "npm"
          : originFromUrl(version),
        integrity: integrity ?? null,
      }),
    )
    requirementsByKey.set(
      key,
      Object.keys({
        ...asStringRecord(details.dependencies),
        ...asStringRecord(details.optionalDependencies),
        ...asStringRecord(details.peerDependencies),
      }),
    )
  }

  const locate = (fromSegments: string[], name: string): string | null => {
    for (let length = fromSegments.length; length >= 0; length -= 1) {
      const key = [...fromSegments.slice(0, length), name].join("/")
      const match = idByKey.get(key)
      if (match !== undefined) return match
    }
    return null
  }

  for (const [key, requirements] of requirementsByKey) {
    const fromId = idByKey.get(key)
    if (!fromId) continue
    for (const name of requirements) {
      const target = locate(splitKey(key), name)
      if (target) builder.connect(fromId, target)
    }
  }

  const workspaces: Workspace[] = Object.entries(
    asRecord(document.workspaces),
  ).map(([path, raw]) => {
    const entry = asRecord(raw)
    const name = asString(entry.name) ?? (path || "root")
    return {
      name,
      version: asString(entry.version),
      path: path || ROOT_PATH,
      dependencies: manifestDependencies(entry as PackageManifest).map(
        (dependency) => ({
          ...dependency,
          packageId: locate(path ? [name] : [], dependency.name),
        }),
      ),
    }
  })
  return { workspaces, packages: builder.build(workspaces) }
}

function splitKey(key: string): string[] {
  const parts = key.split("/")
  const segments: string[] = []
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!
    if (part.startsWith("@") && index + 1 < parts.length) {
      segments.push(`${part}/${parts[index + 1]}`)
      index += 1
    } else {
      segments.push(part)
    }
  }
  return segments
}

function removeTrailingCommas(content: string): string {
  return content.replace(
    /("(?:[^"\\]|\\.)*")|,(?=\s*[}\]])/g,
    (_match, quoted: string | undefined) => quoted ?? "",
  )
}
