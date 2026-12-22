import type {
  DependencyScope,
  GraphPackage,
  PackageManifest,
  PackageOrigin,
  ProjectGraph,
  Workspace,
  DependencyKind,
} from "./types.js"

export const DEPENDENCY_KINDS: DependencyKind[] = [
  "dependencies",
  "optionalDependencies",
  "devDependencies",
]

export function packageId(name: string, version: string): string {
  return `${name}@${version}`
}

export function splitPackageId(id: string): { name: string; version: string } {
  const separator = id.indexOf("@", 1)
  if (separator === -1) return { name: id, version: "" }
  return { name: id.slice(0, separator), version: id.slice(separator + 1) }
}

export function manifestDependencies(
  manifest: PackageManifest,
): Array<{ name: string; range: string; kind: DependencyKind }> {
  const seen = new Set<string>()
  const entries: Array<{ name: string; range: string; kind: DependencyKind }> =
    []
  for (const kind of [
    "optionalDependencies",
    "dependencies",
    "devDependencies",
  ] as const) {
    for (const [name, range] of Object.entries(manifest[kind] ?? {})) {
      if (seen.has(name) || typeof range !== "string") continue
      seen.add(name)
      entries.push({ name, range, kind })
    }
  }
  return entries
}

export function originFromUrl(
  resolved: string | null | undefined,
): PackageOrigin {
  if (!resolved) return "npm"
  if (/^(git\+|git:|git@|ssh:|github:|gitlab:|bitbucket:)/.test(resolved)) {
    return "git"
  }
  if (/^(file:|link:|portal:|workspace:|\.{0,2}\/)/.test(resolved)) {
    return "local"
  }
  if (!/^https?:/.test(resolved)) return "npm"
  const url = URL.canParse(resolved) ? new URL(resolved) : null
  if (!url) return "url"
  if (
    url.hostname === "registry.npmjs.org" ||
    url.hostname === "registry.yarnpkg.com"
  ) {
    return "npm"
  }
  if (url.hostname === "codeload.github.com" || url.hostname === "github.com") {
    return "git"
  }
  return url.pathname.includes("/-/") || url.pathname.includes("/download/")
    ? "private-registry"
    : "url"
}

export class GraphBuilder {
  private readonly packages = new Map<string, GraphPackage>()
  private readonly edges = new Map<string, Set<string>>()

  add(entry: {
    name: string
    version: string
    origin?: PackageOrigin
    integrity?: string | null
    hasInstallScript?: boolean
  }): string {
    const id = packageId(entry.name, entry.version)
    const existing = this.packages.get(id)
    if (existing) {
      existing.integrity ??= entry.integrity ?? null
      existing.hasInstallScript ||= entry.hasInstallScript ?? false
      return id
    }
    this.packages.set(id, {
      id,
      name: entry.name,
      version: entry.version,
      origin: entry.origin ?? "npm",
      integrity: entry.integrity ?? null,
      hasInstallScript: entry.hasInstallScript ?? false,
      dependencies: [],
    })
    this.edges.set(id, new Set())
    return id
  }

  connect(fromId: string, toId: string): void {
    if (fromId !== toId) this.edges.get(fromId)?.add(toId)
  }

  build(workspaces: Workspace[]): GraphPackage[] {
    const roots = workspaces.flatMap((workspace) =>
      workspace.dependencies.flatMap((dependency) =>
        dependency.packageId ? [dependency.packageId] : [],
      ),
    )
    const reachable = new Set<string>()
    const queue = [...roots]
    while (queue.length > 0) {
      const id = queue.pop()!
      if (reachable.has(id) || !this.packages.has(id)) continue
      reachable.add(id)
      queue.push(...(this.edges.get(id) ?? []))
    }
    return [...this.packages.values()]
      .filter((entry) => reachable.has(entry.id))
      .map((entry) => ({
        ...entry,
        dependencies: [...(this.edges.get(entry.id) ?? [])]
          .filter((id) => this.packages.has(id))
          .sort(),
      }))
      .sort((left, right) => (left.id < right.id ? -1 : 1))
  }
}

export interface GraphIndex {
  packages: Map<string, GraphPackage>
  dependents: Map<string, string[]>
  depth: Map<string, number>
  scope: Map<string, DependencyScope>
  direct: Set<string>
  workspaces: Map<string, string[]>
}

export function indexGraph(graph: ProjectGraph): GraphIndex {
  const packages = new Map(graph.packages.map((entry) => [entry.id, entry]))
  const dependents = new Map<string, string[]>()
  for (const entry of graph.packages) {
    for (const dependency of entry.dependencies) {
      const list = dependents.get(dependency)
      if (list) list.push(entry.id)
      else dependents.set(dependency, [entry.id])
    }
  }

  const direct = new Set<string>()
  const productionRoots: string[] = []
  const allRoots: string[] = []
  const workspaces = new Map<string, string[]>()
  for (const workspace of graph.workspaces) {
    const roots: string[] = []
    for (const dependency of workspace.dependencies) {
      if (!dependency.packageId || !packages.has(dependency.packageId)) continue
      direct.add(dependency.packageId)
      roots.push(dependency.packageId)
      allRoots.push(dependency.packageId)
      if (dependency.kind !== "devDependencies") {
        productionRoots.push(dependency.packageId)
      }
    }
    for (const id of breadthFirst(roots, packages).keys()) {
      const list = workspaces.get(id)
      if (list) list.push(workspace.path)
      else workspaces.set(id, [workspace.path])
    }
  }

  const depth = breadthFirst(allRoots, packages)
  const production = breadthFirst(productionRoots, packages)
  const scope = new Map<string, DependencyScope>()
  for (const id of packages.keys()) {
    scope.set(id, production.has(id) ? "production" : "development")
  }
  return { packages, dependents, depth, scope, direct, workspaces }
}

function breadthFirst(
  roots: string[],
  packages: Map<string, GraphPackage>,
): Map<string, number> {
  const depth = new Map<string, number>()
  let frontier = [...new Set(roots)]
  let level = 1
  while (frontier.length > 0) {
    const next: string[] = []
    for (const id of frontier) {
      if (depth.has(id)) continue
      depth.set(id, level)
      next.push(...(packages.get(id)?.dependencies ?? []))
    }
    frontier = next
    level += 1
  }
  return depth
}

export function introductionPaths(
  id: string,
  dependentsOf: (id: string) => string[],
  isDirect: (id: string) => boolean,
  limit = 5,
): string[][] {
  const paths: string[][] = []
  const visited = new Set<string>([id])
  let frontier: string[][] = [[id]]
  if (isDirect(id)) paths.push([id])
  while (frontier.length > 0 && paths.length < limit) {
    const next: string[][] = []
    for (const path of frontier) {
      for (const dependent of dependentsOf(path[0]!)) {
        if (visited.has(dependent)) continue
        visited.add(dependent)
        const extended = [dependent, ...path]
        if (isDirect(dependent)) {
          paths.push(extended)
          if (paths.length >= limit) return paths
        }
        next.push(extended)
      }
    }
    frontier = next
  }
  return paths
}

export function withoutDevelopment(graph: ProjectGraph): ProjectGraph {
  const workspaces = graph.workspaces.map((workspace) => ({
    ...workspace,
    dependencies: workspace.dependencies.filter(
      (dependency) => dependency.kind !== "devDependencies",
    ),
  }))
  const packages = new Map(graph.packages.map((entry) => [entry.id, entry]))
  const roots = workspaces.flatMap((workspace) =>
    workspace.dependencies.flatMap((dependency) =>
      dependency.packageId ? [dependency.packageId] : [],
    ),
  )
  const reachable = breadthFirst(roots, packages)
  return {
    ...graph,
    workspaces,
    packages: graph.packages.filter((entry) => reachable.has(entry.id)),
  }
}
