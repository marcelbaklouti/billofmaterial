import { ProjectError } from "../errors.js"
import { GraphBuilder, manifestDependencies, originFromUrl } from "../graph.js"
import type { PackageManifest, Workspace } from "../types.js"
import {
  asRecord,
  asString,
  asStringRecord,
  ROOT_PATH,
  type LockfileInput,
  type LockfileResult,
} from "./shared.js"

interface LockEntry {
  name?: string
  version?: string
  resolved?: string
  integrity?: string
  link?: boolean
  hasInstallScript?: boolean
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

const MODULES_SEGMENT = "node_modules/"

export function parseNpmLockfile(input: LockfileInput): LockfileResult {
  let document: Record<string, unknown>
  try {
    document = asRecord(JSON.parse(input.content))
  } catch {
    throw new ProjectError(
      "invalid-lockfile",
      "package-lock.json is not valid JSON. Run npm install to regenerate it.",
    )
  }
  const entries = asRecord(document.packages)
  return Object.keys(entries).length > 0
    ? parseFlatEntries(entries as Record<string, LockEntry>)
    : parseNestedEntries(document, input)
}

function nameFromPath(path: string): string {
  return path.slice(path.lastIndexOf(MODULES_SEGMENT) + MODULES_SEGMENT.length)
}

function parseFlatEntries(entries: Record<string, LockEntry>): LockfileResult {
  const builder = new GraphBuilder()
  const idByPath = new Map<string, string>()
  const workspacePaths: string[] = []

  for (const [path, entry] of Object.entries(entries)) {
    if (!path.includes(MODULES_SEGMENT)) {
      workspacePaths.push(path)
      continue
    }
    if (entry.link || !entry.version) continue
    const name = entry.name ?? nameFromPath(path)
    idByPath.set(
      path,
      builder.add({
        name,
        version: entry.version,
        origin: originFromUrl(entry.resolved),
        integrity: entry.integrity ?? null,
        hasInstallScript: entry.hasInstallScript ?? false,
      }),
    )
  }

  const locate = (fromPath: string, dependency: string): string | null => {
    let base = fromPath
    for (;;) {
      const candidate = `${base ? `${base}/` : ""}${MODULES_SEGMENT}${dependency}`
      if (entries[candidate]) return idByPath.get(candidate) ?? null
      if (!base) return null
      const nested = base.lastIndexOf(`/${MODULES_SEGMENT}`)
      if (nested !== -1) base = base.slice(0, nested)
      else if (base.startsWith(MODULES_SEGMENT)) base = ""
      else base = base.includes("/") ? base.slice(0, base.lastIndexOf("/")) : ""
    }
  }

  for (const [path, id] of idByPath) {
    const entry = entries[path]!
    for (const name of Object.keys({
      ...entry.dependencies,
      ...entry.optionalDependencies,
      ...entry.peerDependencies,
    })) {
      const target = locate(path, name)
      if (target) builder.connect(id, target)
    }
  }

  const workspaces: Workspace[] = workspacePaths.map((path) => {
    const entry = entries[path]!
    return {
      name: entry.name ?? (path || "root"),
      version: entry.version ?? null,
      path: path || ROOT_PATH,
      dependencies: manifestDependencies(entry as PackageManifest).map(
        (dependency) => ({
          ...dependency,
          packageId: locate(path, dependency.name),
        }),
      ),
    }
  })
  return { workspaces, packages: builder.build(workspaces) }
}

interface NestedNode {
  id: string | null
  requires: string[]
  children: Map<string, NestedNode>
  parent: NestedNode | null
}

function parseNestedEntries(
  document: Record<string, unknown>,
  input: LockfileInput,
): LockfileResult {
  const builder = new GraphBuilder()
  const root: NestedNode = {
    id: null,
    requires: [],
    children: new Map(),
    parent: null,
  }
  const nodes: NestedNode[] = []

  const visit = (value: unknown, parent: NestedNode): void => {
    for (const [name, raw] of Object.entries(asRecord(value))) {
      const entry = asRecord(raw)
      const version = asString(entry.version)
      if (!version) continue
      const isUrl = /[:/]/.test(version)
      const node: NestedNode = {
        id: builder.add({
          name,
          version,
          origin: originFromUrl(isUrl ? version : asString(entry.resolved)),
          integrity: asString(entry.integrity),
        }),
        requires: Object.keys(asStringRecord(entry.requires)),
        children: new Map(),
        parent,
      }
      parent.children.set(name, node)
      nodes.push(node)
      visit(entry.dependencies, node)
    }
  }
  visit(document.dependencies, root)

  const locate = (from: NestedNode, name: string): string | null => {
    let current: NestedNode | null = from
    while (current) {
      const match = current.children.get(name)
      if (match) return match.id
      current = current.parent
    }
    return null
  }

  for (const node of nodes) {
    for (const name of node.requires) {
      const target = locate(node, name)
      if (node.id && target) builder.connect(node.id, target)
    }
  }

  const workspaces: Workspace[] = input.manifests.map(({ path, manifest }) => ({
    name: manifest.name ?? path,
    version: manifest.version ?? null,
    path,
    dependencies: manifestDependencies(manifest).map((dependency) => ({
      ...dependency,
      packageId: locate(root, dependency.name),
    })),
  }))
  return { workspaces, packages: builder.build(workspaces) }
}
