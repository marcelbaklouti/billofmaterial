import semver from "semver"

import { ProjectError } from "./errors.js"
import { GraphBuilder } from "./graph.js"
import { fetchPackument, type Packument } from "./sources/registry.js"
import type { FetchOutcome, HttpClient } from "./sources/http.js"
import type { DirectDependency, KnownUnknown, ProjectGraph } from "./types.js"

interface Request {
  name: string
  range: string
  assign: (id: string) => void
}

export interface ResolveOptions {
  maximumComponents: number
  onProgress?: (resolved: number, queued: number) => void
  onRequirement?: (name: string, range: string) => void
}

const LOCAL_RANGE = /^(workspace:|link:|file:|portal:)/
const REMOTE_RANGE =
  /^(git\+|git:|git@|ssh:|https?:|github:|gitlab:|bitbucket:|gist:)|^[\w.-]+\/[\w.-]+/

export async function resolveFromRegistry(
  graph: ProjectGraph,
  http: HttpClient,
  options: ResolveOptions,
): Promise<ProjectGraph> {
  const builder = new GraphBuilder()
  const packuments = new Map<string, FetchOutcome<Packument>>()
  const selected = new Map<string, Map<string, string>>()
  const requiredPeers: Array<{ id: string; name: string; range: string }> = []
  const unresolved = new Map<string, KnownUnknown>()
  const memberNames = new Set(
    graph.workspaces.map((workspace) => workspace.name),
  )
  let componentCount = 0

  const reject = (
    name: string,
    range: string,
    reason: string,
    category: KnownUnknown["category"],
  ) => {
    unresolved.set(`${name}@${range}`, {
      name,
      version: range,
      reason,
      category,
    })
  }

  const normalize = (
    name: string,
    declared: string,
  ): { name: string; range: string } | null => {
    const override = graph.overrides[name]
    const range = override && !override.startsWith("$") ? override : declared
    if (memberNames.has(name) || LOCAL_RANGE.test(range)) return null
    if (range.startsWith("npm:")) {
      const target = range.slice(4)
      const separator = target.indexOf("@", 1)
      return separator === -1
        ? { name: target, range: "*" }
        : {
            name: target.slice(0, separator),
            range: target.slice(separator + 1),
          }
    }
    if (range.startsWith("catalog:")) {
      reject(
        name,
        range,
        "Uses a catalog entry that was not found in pnpm-workspace.yaml.",
        "unsupported",
      )
      return null
    }
    if (REMOTE_RANGE.test(range)) {
      reject(
        name,
        range,
        "Installed from a git repository or URL, which needs a lockfile to resolve.",
        "unsupported",
      )
      return null
    }
    return { name, range: range.trim() || "*" }
  }

  const findSelected = (name: string, range: string): string | null => {
    const versions = selected.get(name)
    if (!versions || !semver.validRange(range)) return null
    const match = semver.maxSatisfying([...versions.keys()], range)
    return match ? versions.get(match)! : null
  }

  const processQueue = async (initial: Request[]): Promise<void> => {
    let queue = initial
    while (queue.length > 0) {
      const requests = queue.flatMap((request) => {
        const target = normalize(request.name, request.range)
        return target ? [{ ...request, ...target }] : []
      })
      const missing = [
        ...new Set(requests.map((request) => request.name)),
      ].filter((name) => !packuments.has(name))
      await Promise.all(
        missing.map(async (name) => {
          packuments.set(name, await fetchPackument(http, name))
        }),
      )

      const next: Request[] = []
      requests.sort((left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
      )
      for (const { name, range, assign } of requests) {
        options.onRequirement?.(name, range)
        const reused = findSelected(name, range)
        if (reused) {
          assign(reused)
          continue
        }
        const outcome = packuments.get(name)!
        if (outcome.status !== "ok") {
          reject(
            name,
            range,
            outcome.status === "missing"
              ? "Not found on the public npm registry. It may be a private package."
              : "The npm registry did not respond.",
            outcome.status === "missing" ? "not-found" : "source-unavailable",
          )
          continue
        }
        const version = selectVersion(outcome.data, range)
        if (!version) {
          reject(
            name,
            range,
            `No published version satisfies ${range}.`,
            "not-found",
          )
          continue
        }
        const manifest = outcome.data.versions[version]!
        const id = builder.add({
          name,
          version,
          integrity: manifest.integrity,
          hasInstallScript: manifest.hasInstallScript,
        })
        const versions = selected.get(name) ?? new Map<string, string>()
        assign(id)
        if (versions.has(version)) continue
        versions.set(version, id)
        selected.set(name, versions)
        componentCount += 1
        if (componentCount > options.maximumComponents) {
          throw new ProjectError(
            "too-many-components",
            `This project resolves to more than ${options.maximumComponents} packages. Use the command line tool for projects of this size.`,
          )
        }
        for (const [dependency, dependencyRange] of [
          ...Object.entries(manifest.dependencies),
          ...Object.entries(manifest.optionalDependencies),
        ]) {
          next.push({
            name: dependency,
            range: dependencyRange,
            assign: (targetId) => builder.connect(id, targetId),
          })
        }
        for (const [peer, peerRange] of Object.entries(
          manifest.requiredPeers,
        )) {
          requiredPeers.push({ id, name: peer, range: peerRange })
        }
      }
      options.onProgress?.(componentCount, next.length)
      queue = next
    }
  }

  const workspaces = graph.workspaces.map((workspace) => ({
    ...workspace,
    dependencies: workspace.dependencies.map((dependency) => ({
      ...dependency,
    })),
  }))
  const roots: Request[] = workspaces.flatMap((workspace) =>
    workspace.dependencies.map((dependency: DirectDependency) => ({
      name: dependency.name,
      range: dependency.range,
      assign: (id: string) => {
        dependency.packageId = id
      },
    })),
  )
  await processQueue(roots)

  while (requiredPeers.length > 0) {
    const pending = requiredPeers.splice(0)
    const missing: Request[] = []
    for (const peer of pending) {
      const installed = selected.get(peer.name)
      const match =
        findSelected(peer.name, peer.range) ??
        (installed ? [...installed.values()].at(-1)! : null)
      if (match) builder.connect(peer.id, match)
      else {
        missing.push({
          name: peer.name,
          range: peer.range,
          assign: (id) => builder.connect(peer.id, id),
        })
      }
    }
    await processQueue(missing)
  }

  return {
    ...graph,
    resolution: "registry",
    workspaces,
    packages: builder.build(workspaces),
    unresolved: [...graph.unresolved, ...unresolved.values()],
  }
}

export function selectVersion(
  packument: Packument,
  range: string,
): string | null {
  const tagged = packument.tags[range]
  if (tagged && packument.versions[tagged]) return tagged
  if (!semver.validRange(range)) return null
  const latest = packument.tags.latest
  if (latest && packument.versions[latest] && semver.satisfies(latest, range)) {
    return latest
  }
  return semver.maxSatisfying(Object.keys(packument.versions), range)
}
