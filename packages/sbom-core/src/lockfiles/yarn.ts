import { parse as parseYaml } from "yaml"

import { ProjectError } from "../errors.js"
import {
  GraphBuilder,
  manifestDependencies,
  originFromUrl,
  splitPackageId,
} from "../graph.js"
import type { Workspace } from "../types.js"
import {
  asRecord,
  asString,
  asStringRecord,
  isLocalRange,
  type LockfileInput,
  type LockfileResult,
} from "./shared.js"

interface YarnEntry {
  selectors: string[]
  name: string
  version: string
  resolved: string | null
  integrity: string | null
  local: boolean
  dependencies: Record<string, string>
}

export function parseYarnLockfile(input: LockfileInput): LockfileResult {
  const isBerry = /^__metadata:/m.test(input.content)
  const entries = isBerry
    ? readBerryEntries(input.content)
    : readClassicEntries(input.content)

  const builder = new GraphBuilder()
  const idBySelector = new Map<string, string | null>()
  const connections: Array<{ id: string; entry: YarnEntry }> = []
  for (const entry of entries) {
    const id = entry.local
      ? null
      : builder.add({
          name: entry.name,
          version: entry.version,
          origin: originFromUrl(entry.resolved),
          integrity: entry.integrity,
        })
    for (const selector of entry.selectors) idBySelector.set(selector, id)
    if (id) connections.push({ id, entry })
  }

  const locate = (name: string, range: string): string | null => {
    for (const selector of [
      `${name}@${range}`,
      `${name}@npm:${range}`,
      `${name}@${range.replace(/^npm:/, "")}`,
    ]) {
      const match = idBySelector.get(selector)
      if (match !== undefined) return match
    }
    if (!isBerry || isLocalRange(range)) return null
    const candidates = entries.filter(
      (entry) =>
        !entry.local &&
        entry.selectors.some(
          (selector) => splitPackageId(selector).name === name,
        ),
    )
    return candidates.length === 1
      ? (idBySelector.get(candidates[0]!.selectors[0]!) ?? null)
      : null
  }

  for (const { id, entry } of connections) {
    for (const [name, range] of Object.entries(entry.dependencies)) {
      const target = locate(name, range)
      if (target) builder.connect(id, target)
    }
  }

  const workspaces: Workspace[] = input.manifests.map(({ path, manifest }) => ({
    name: manifest.name ?? path,
    version: manifest.version ?? null,
    path,
    dependencies: manifestDependencies(manifest).map((dependency) => ({
      ...dependency,
      packageId: locate(dependency.name, dependency.range),
    })),
  }))
  return { workspaces, packages: builder.build(workspaces) }
}

function readBerryEntries(content: string): YarnEntry[] {
  let document: Record<string, unknown>
  try {
    document = asRecord(parseYaml(content, { maxAliasCount: 0 }))
  } catch {
    throw new ProjectError(
      "invalid-lockfile",
      "yarn.lock could not be read. It may contain merge conflict markers.",
    )
  }
  const entries: YarnEntry[] = []
  for (const [key, raw] of Object.entries(document)) {
    if (key === "__metadata") continue
    const entry = asRecord(raw)
    const resolution = asString(entry.resolution) ?? key
    const located = splitPackageId(resolution)
    const version = String(entry.version ?? "")
    const reference = located.version.replace(/^npm:/, "")
    const local = /^(workspace|link|portal):/.test(located.version)
    entries.push({
      selectors: key.split(/,\s*/),
      name: located.name,
      version,
      resolved:
        located.version.startsWith("npm:") ||
        located.version.startsWith("patch:")
          ? null
          : reference,
      integrity: null,
      local,
      dependencies: asStringRecord(entry.dependencies),
    })
  }
  return entries
}

function unquote(value: string): string {
  const trimmed = value.trim()
  return trimmed.startsWith('"') && trimmed.endsWith('"')
    ? trimmed.slice(1, -1)
    : trimmed
}

function readClassicEntries(content: string): YarnEntry[] {
  if (!content.includes("yarn lockfile v1")) {
    throw new ProjectError(
      "invalid-lockfile",
      "yarn.lock is not in a format this tool recognises.",
    )
  }
  const entries: YarnEntry[] = []
  let current: YarnEntry | null = null
  let readingDependencies = false

  for (const line of content.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue
    if (/^[<=>]{7}/.test(line)) {
      throw new ProjectError(
        "invalid-lockfile",
        "yarn.lock contains merge conflict markers. Resolve them and try again.",
      )
    }
    if (!line.startsWith(" ")) {
      const selectors = line.replace(/:\s*$/, "").split(/,\s*/).map(unquote)
      const first = splitPackageId(selectors[0]!)
      const alias = first.version.startsWith("npm:")
        ? splitPackageId(first.version.slice(4)).name
        : first.name
      current = {
        selectors,
        name: alias,
        version: "",
        resolved: null,
        integrity: null,
        local: false,
        dependencies: {},
      }
      entries.push(current)
      readingDependencies = false
      continue
    }
    if (!current) continue
    const depth = line.length - line.trimStart().length
    const match = /^("[^"]+"|\S+)\s*(.*)$/.exec(line.trim())
    if (!match) continue
    const field = unquote(match[1]!)
    const value = unquote(match[2] ?? "")
    if (depth === 2) {
      readingDependencies =
        field === "dependencies:" || field === "optionalDependencies:"
      if (field === "version") current.version = value
      else if (field === "resolved") current.resolved = value.split("#")[0]!
      else if (field === "integrity") current.integrity = value
    } else if (readingDependencies) {
      current.dependencies[field] = value
    }
  }
  return entries.filter((entry) => entry.version)
}
