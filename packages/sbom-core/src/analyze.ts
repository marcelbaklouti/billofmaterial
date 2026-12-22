import semver from "semver"

import { compareSeverity } from "./cvss.js"
import { ProjectError } from "./errors.js"
import { indexGraph, withoutDevelopment } from "./graph.js"
import { classifyLicense } from "./license.js"
import { planRemediation } from "./remediation.js"
import { resolveFromRegistry } from "./resolve.js"
import { assessRisk } from "./risk.js"
import {
  fetchReleaseHistory,
  fetchScorecard,
  scorecardProject,
  type ReleaseHistory,
} from "./sources/depsdev.js"
import { fetchWeeklyDownloads } from "./sources/downloads.js"
import { HttpClient, type FetchOutcome } from "./sources/http.js"
import { lookupVulnerabilities } from "./sources/osv.js"
import { fetchPackageMetadata } from "./sources/registry.js"
import {
  fetchExploitProbabilities,
  fetchKnownExploited,
} from "./sources/threat.js"
import { collectEvidence, summarize } from "./summary.js"
import type {
  AnalysisOptions,
  Component,
  GraphPackage,
  KnownUnknown,
  ProjectGraph,
  SBOMReport,
  SourceName,
  SourceStatus,
  Vulnerability,
} from "./types.js"
import { TOOL_VERSION } from "./version.js"

const DEFAULT_CONCURRENCY = 40
export const DEFAULT_COMPONENT_LIMIT = 5_000

export async function analyzeProject(
  input: ProjectGraph,
  options: AnalysisOptions = {},
): Promise<SBOMReport> {
  const { onEvent, signal } = options
  const limit = options.maximumComponents ?? DEFAULT_COMPONENT_LIMIT
  const http = new HttpClient(
    options.concurrency ?? DEFAULT_CONCURRENCY,
    signal,
  )
  let graph =
    options.includeDevelopment === false ? withoutDevelopment(input) : input

  if (graph.resolution === "pending") {
    onEvent?.({
      type: "stage",
      stage: "resolving",
      message: "Resolving versions from the npm registry",
    })
    graph = await resolveFromRegistry(graph, http, {
      maximumComponents: limit,
      onProgress: (resolved, queued) =>
        onEvent?.({ type: "resolving", resolved, queued }),
    })
  }
  if (graph.packages.length > limit) {
    throw new ProjectError(
      "too-many-components",
      `This project has ${graph.packages.length.toLocaleString("en-US")} packages. The limit here is ${limit.toLocaleString("en-US")}.`,
    )
  }
  onEvent?.({ type: "graph", graph })

  const index = indexGraph(graph)
  const queryable = graph.packages.filter(isQueryable)
  const sources = new SourceTracker()

  onEvent?.({
    type: "stage",
    stage: "vulnerabilities",
    message: "Checking the OSV vulnerability database",
  })
  const lookup = await lookupVulnerabilities(http, queryable)
  sources.record("osv", lookup.requested, lookup.failedIds.size)
  await enrichThreatData(http, lookup.vulnerabilities, sources)

  onEvent?.({
    type: "stage",
    stage: "inspecting",
    message: "Inspecting each package",
  })
  const downloads = fetchWeeklyDownloads(
    http,
    queryable.map((entry) => entry.name),
    new Set(
      queryable
        .filter(
          (entry) => entry.name.startsWith("@") && index.direct.has(entry.id),
        )
        .map((entry) => entry.name),
    ),
  )
  const histories = new Map<string, Promise<FetchOutcome<ReleaseHistory>>>()
  const historyOf = (name: string) => {
    const existing = histories.get(name)
    if (existing) return existing
    const request = fetchReleaseHistory(http, name)
    histories.set(name, request)
    return request
  }

  const requirements = new Map<string, Record<string, string>>()
  const knownUnknowns: KnownUnknown[] = [...graph.unresolved]
  let completed = 0

  const inspect = async (
    entry: GraphPackage,
  ): Promise<Omit<Component, "itemNumber">> => {
    const queried = isQueryable(entry)
    const [metadataOutcome, historyOutcome, downloadResult] = queried
      ? await Promise.all([
          fetchPackageMetadata(http, entry.name, entry.version),
          historyOf(entry.name),
          downloads,
        ])
      : [null, null, null]
    const metadata =
      metadataOutcome?.status === "ok" ? metadataOutcome.data : null
    const history = historyOutcome?.status === "ok" ? historyOutcome.data : null
    const project = index.direct.has(entry.id)
      ? (scorecardProject(metadata?.repository ?? null) ??
        scorecardProject(metadata?.homepage ?? null))
      : null
    const scorecardOutcome = project
      ? await fetchScorecard(http, project)
      : null

    if (queried) {
      sources.record("npm", 1, metadataOutcome?.status === "failed" ? 1 : 0)
      sources.record("depsdev", 1, historyOutcome?.status === "failed" ? 1 : 0)
    }
    if (metadata) requirements.set(entry.id, metadata.requirements)
    else knownUnknowns.push(describeUnknown(entry, metadataOutcome))

    const latestVersion = history?.latestVersion ?? null
    const subject = {
      id: entry.id,
      name: entry.name,
      version: entry.version,
      origin: entry.origin,
      scope: index.scope.get(entry.id)!,
      direct: index.direct.has(entry.id),
      depth: index.depth.get(entry.id) ?? 1,
      dependencies: entry.dependencies,
      dependents: index.dependents.get(entry.id) ?? [],
      workspaces: index.workspaces.get(entry.id) ?? [],
      description: metadata?.description ?? null,
      license: classifyLicense(metadata?.license ?? null),
      homepage: metadata?.homepage ?? null,
      repository: metadata?.repository ?? null,
      supplier: metadata?.supplier ?? null,
      integrity: entry.integrity ?? metadata?.integrity ?? null,
      shasum: metadata?.shasum ?? null,
      installSize: metadata?.installSize ?? null,
      publishedAt: history?.publishedAt[entry.version] ?? null,
      latestVersion,
      latestPublishedAt: latestVersion
        ? (history?.publishedAt[latestVersion] ?? null)
        : null,
      weeklyDownloads: downloadResult?.downloads.get(entry.name) ?? null,
      scorecard:
        scorecardOutcome?.status === "ok" ? scorecardOutcome.data : null,
      deprecated: metadata?.deprecated ?? null,
      hasInstallScript:
        entry.hasInstallScript || (metadata?.hasInstallScript ?? false),
      hasProvenance: metadata?.hasProvenance ?? false,
      vulnerabilities: [...(lookup.vulnerabilities.get(entry.id) ?? [])].sort(
        (left, right) =>
          compareSeverity(left.severity, right.severity) ||
          (right.cvssScore ?? 0) - (left.cvssScore ?? 0),
      ),
      metadataAvailable: metadata !== null,
    }
    const risk = assessRisk(subject)
    completed += 1
    onEvent?.({
      type: "component",
      id: entry.id,
      level: risk.level,
      completed,
      total: graph.packages.length,
    })
    return { ...subject, risk }
  }

  const inspected = await Promise.all(graph.packages.map(inspect))
  const downloadResult = await downloads
  sources.record("downloads", downloadResult.requested, downloadResult.failed)

  const components: Component[] = inspected
    .sort(comparePartsListOrder)
    .map((component, position) => ({ itemNumber: position + 1, ...component }))

  onEvent?.({
    type: "stage",
    stage: "remediation",
    message: "Working out what to fix",
  })
  const releases = new Map<string, ReleaseHistory>()
  for (const [name, request] of histories) {
    const outcome = await request
    if (outcome.status === "ok") releases.set(name, outcome.data)
  }
  const remediation = await planRemediation(http, {
    components,
    workspaces: graph.workspaces,
    packageManager: graph.packageManager,
    requirementsOf: (id) => requirements.get(id) ?? {},
    isPublished: (name, version) =>
      version in (releases.get(name)?.publishedAt ?? {}),
    supportedVersion: (name) => {
      const history = releases.get(name)
      return history && !history.latestDeprecated ? history.latestVersion : null
    },
  })

  const resolution = graph.resolution === "lockfile" ? "lockfile" : "registry"
  const sourceStatuses = sources.statuses()
  const report: SBOMReport = {
    schemaVersion: 1,
    serialNumber: `urn:uuid:${crypto.randomUUID()}`,
    toolVersion: TOOL_VERSION,
    generatedAt: new Date().toISOString(),
    project: {
      name: graph.name,
      version: graph.version,
      license: graph.license,
      packageManager: graph.packageManager,
      resolution,
      lockfileName: graph.lockfileName,
    },
    workspaces: graph.workspaces,
    components,
    summary: summarize(components),
    remediation,
    evidence: collectEvidence({
      components,
      knownUnknowns,
      sources: sourceStatuses,
      resolution,
      lockfileName: graph.lockfileName,
    }),
    knownUnknowns: knownUnknowns.sort((left, right) =>
      left.name < right.name ? -1 : 1,
    ),
    sources: sourceStatuses,
  }
  onEvent?.({ type: "complete", report })
  return report
}

function isQueryable(entry: GraphPackage): boolean {
  return entry.origin === "npm" && semver.valid(entry.version) !== null
}

function comparePartsListOrder(
  left: Omit<Component, "itemNumber">,
  right: Omit<Component, "itemNumber">,
): number {
  return (
    left.depth - right.depth ||
    Number(left.scope === "development") -
      Number(right.scope === "development") ||
    (left.id < right.id ? -1 : 1)
  )
}

function describeUnknown(
  entry: GraphPackage,
  outcome: FetchOutcome<unknown> | null,
): KnownUnknown {
  const base = { name: entry.name, version: entry.version }
  if (outcome?.status === "missing") {
    return {
      ...base,
      reason:
        "This version is not on the public npm registry. It may be private or unpublished.",
      category: "not-found",
    }
  }
  if (outcome?.status === "failed") {
    return {
      ...base,
      reason: "The npm registry did not respond.",
      category: "source-unavailable",
    }
  }
  const reasons: Record<GraphPackage["origin"], string> = {
    "private-registry":
      "Installed from a private registry, so it was not looked up.",
    git: "Installed from a git repository, so npm data does not apply.",
    local: "Installed from a local path.",
    url: "Installed from a URL outside the npm registry.",
    npm: "The version is not a valid semantic version.",
  }
  return {
    ...base,
    reason: reasons[entry.origin],
    category: entry.origin === "private-registry" ? "private" : "unsupported",
  }
}

async function enrichThreatData(
  http: HttpClient,
  vulnerabilities: Map<string, Vulnerability[]>,
  sources: SourceTracker,
): Promise<void> {
  const all = [...vulnerabilities.values()].flat()
  const identifiersOf = (entry: Vulnerability) =>
    [entry.id, ...entry.aliases].filter((id) => /^CVE-\d{4}-\d+$/.test(id))
  const identifiers = [...new Set(all.flatMap(identifiersOf))]
  if (identifiers.length === 0) {
    sources.skip("epss")
    sources.skip("kev")
    return
  }
  const [likelihood, exploited] = await Promise.all([
    fetchExploitProbabilities(http, identifiers),
    fetchKnownExploited(http),
  ])
  sources.record("epss", identifiers.length, likelihood.failed)
  sources.record("kev", 1, exploited ? 0 : 1)
  for (const vulnerability of all) {
    const own = identifiersOf(vulnerability)
    const probabilities = own.flatMap((id) => {
      const probability = likelihood.probabilities.get(id)
      return probability === undefined ? [] : [probability]
    })
    vulnerability.exploitProbability =
      probabilities.length > 0 ? Math.max(...probabilities) : null
    vulnerability.knownExploited = own.some((id) => exploited?.has(id) ?? false)
  }
}

class SourceTracker {
  private readonly counts = new Map<
    SourceName,
    { requested: number; failed: number }
  >()
  private readonly skipped = new Set<SourceName>()

  record(name: SourceName, requested: number, failed: number): void {
    const count = this.counts.get(name) ?? { requested: 0, failed: 0 }
    count.requested += requested
    count.failed += failed
    this.counts.set(name, count)
  }

  skip(name: SourceName): void {
    this.skipped.add(name)
  }

  statuses(): SourceStatus[] {
    const names: SourceName[] = [
      "osv",
      "npm",
      "depsdev",
      "downloads",
      "epss",
      "kev",
    ]
    return names.map((name) => {
      const { requested, failed } = this.counts.get(name) ?? {
        requested: 0,
        failed: 0,
      }
      return {
        name,
        requested,
        failed,
        state:
          this.skipped.has(name) || requested === 0
            ? "skipped"
            : failed === 0
              ? "complete"
              : failed >= requested
                ? "unavailable"
                : "partial",
      }
    })
  }
}
