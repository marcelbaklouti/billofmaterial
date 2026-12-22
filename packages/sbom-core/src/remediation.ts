import semver from "semver"

import { introductionPaths } from "./graph.js"
import { resolveFromRegistry } from "./resolve.js"
import { compareRisk } from "./risk.js"
import { lookupVulnerabilities, type PackageQuery } from "./sources/osv.js"
import type { HttpClient } from "./sources/http.js"
import { fetchPackument } from "./sources/registry.js"
import type {
  Component,
  PackageManager,
  RemediationPlan,
  RemediationStep,
  RemediationTarget,
  VersionChange,
  Vulnerability,
  Workspace,
} from "./types.js"

const VERIFICATION_ROUNDS = 4
const PARENT_LIMIT = 60
const SIMULATION_LIMIT = 1_500

interface ParentUpgrade {
  version: string
  clears: Set<string>
  needsRefresh: Set<string>
}

interface Candidate {
  component: Component
  version: string
  verified: boolean
}

export interface RemediationInput {
  components: Component[]
  workspaces: Workspace[]
  packageManager: PackageManager
  requirementsOf: (componentId: string) => Record<string, string>
  isPublished: (name: string, version: string) => boolean
  supportedVersion: (name: string) => string | null
}

export async function planRemediation(
  http: HttpClient,
  input: RemediationInput,
): Promise<RemediationPlan> {
  const byId = new Map(input.components.map((entry) => [entry.id, entry]))
  const affected = input.components.filter(
    (component) => component.vulnerabilities.length > 0,
  )
  const actionable = input.components.filter(
    (component) =>
      component.vulnerabilities.length > 0 ||
      (component.direct && component.deprecated !== null),
  )
  const candidates = await verifyCandidates(
    http,
    actionable.flatMap((component) => {
      if (component.vulnerabilities.length === 0) {
        const supported = input.supportedVersion(component.name)
        return supported && isNewer(supported, component.version)
          ? [{ component, version: supported, verified: false }]
          : []
      }
      const version = highestFix(component.vulnerabilities)
      return version && !isMalicious(component)
        ? [{ component, version, verified: false }]
        : []
    }),
    input.isPublished,
  )
  const targets = collectTargets(input.workspaces)
  const parents = await findParentUpgrades(
    http,
    input,
    byId,
    affected,
    candidates,
  )
  const refreshNames = new Set<string>()

  const coveringParents = (component: Component): string[] => {
    const ancestors = directAncestors(component.id, byId)
    const covered = ancestors.every((id) => {
      const upgrade = parents.get(id)
      return (
        upgrade?.clears.has(component.id) &&
        (supportsRefresh(input.packageManager) ||
          !upgrade.needsRefresh.has(component.id))
      )
    })
    return covered ? ancestors : []
  }

  const coverage = new Map<string, string[]>()
  const coversByParent = new Map<string, string[]>()
  for (const component of affected) {
    if (component.direct) continue
    const ancestors = coveringParents(component)
    if (ancestors.length === 0) continue
    coverage.set(component.id, ancestors)
    for (const id of ancestors) {
      coversByParent.set(id, [...(coversByParent.get(id) ?? []), component.id])
      if (parents.get(id)!.needsRefresh.has(component.id)) {
        refreshNames.add(component.name)
      }
    }
  }

  const steps: RemediationStep[] = []
  for (const component of input.components) {
    const covers = coversByParent.get(component.id) ?? []
    const isAffected = component.vulnerabilities.length > 0
    const isObsolete = component.direct && component.deprecated !== null
    if (!isAffected && !isObsolete && covers.length === 0) continue

    const malicious = isMalicious(component)
    const candidate = candidates.get(component.id)
    const parentVersion =
      covers.length > 0 ? parents.get(component.id)!.version : null
    const toVersion = parentVersion ?? candidate?.version ?? null
    const verified = parentVersion !== null || (candidate?.verified ?? false)
    const resolves = toVersion
      ? component.vulnerabilities
          .filter((entry) => verified || entry.fixedIn)
          .map((entry) => entry.id)
      : []
    const change = toVersion
      ? changeBetween(component.version, toVersion)
      : "none"
    const step: RemediationStep = {
      componentId: component.id,
      name: component.name,
      fromVersion: component.version,
      toVersion,
      action: "monitor",
      change,
      level: [component, ...covers.map((id) => byId.get(id)!)]
        .map((entry) => entry.risk.level)
        .sort(compareRisk)[0]!,
      reason: "No fixed release has been published yet.",
      resolves,
      unresolved: component.vulnerabilities
        .filter((entry) => !resolves.includes(entry.id))
        .map((entry) => entry.id),
      verified,
      introducedBy: introductionPaths(
        component.id,
        (id) => byId.get(id)?.dependents ?? [],
        (id) => byId.get(id)?.direct ?? false,
        3,
      ),
      covers,
      coveredBy: coverage.get(component.id) ?? [],
      targets: targets.get(component.id) ?? [],
    }

    if (malicious) {
      step.action = "remove"
      step.toVersion = null
      step.reason =
        "This version is reported as malicious. Remove it and rotate any credentials it could reach."
    } else if (step.coveredBy.length > 0) {
      step.action = "covered"
      step.toVersion = null
      step.change = "none"
      step.resolves = component.vulnerabilities.map((entry) => entry.id)
      step.unresolved = []
      step.verified = true
      step.reason = `Goes away when you upgrade ${describe(step.coveredBy, byId)}.`
    } else if (toVersion && component.direct) {
      step.action = "upgrade"
      const advice =
        change === "major"
          ? "This is a new major version. Check its changelog before merging."
          : "This is a compatible upgrade."
      step.reason =
        !isAffected && isObsolete
          ? `The installed version is deprecated. ${advice}`
          : advice
    } else if (toVersion) {
      const blockedBy = component.dependents.filter((id) => {
        const range = input.requirementsOf(id)[component.name]
        return !range || !semver.satisfies(toVersion, range)
      })
      if (blockedBy.length === 0 && supportsRefresh(input.packageManager)) {
        step.action = "refresh"
        refreshNames.add(component.name)
        step.reason =
          "Every package that needs it already accepts the fixed version. Updating the lockfile is enough."
      } else {
        step.action = "override"
        step.reason =
          change === "major"
            ? `Pinned by ${describe(blockedBy, byId)}. Forcing a new major version can break it, so test first.`
            : "No release of the packages that need it brings the fix, so the version has to be forced."
      }
    } else if (!isAffected) {
      step.action = "replace"
      step.reason = component.deprecated!
    }
    steps.push(step)
  }

  steps.sort(
    (left, right) =>
      Number(left.action === "covered") - Number(right.action === "covered") ||
      compareRisk(left.level, right.level) ||
      right.resolves.length - left.resolves.length ||
      (left.name < right.name ? -1 : 1),
  )
  return {
    steps,
    commands: buildCommands(
      steps,
      [...refreshNames].sort(),
      input.packageManager,
    ),
    overrides: buildOverrides(steps, input.packageManager),
  }
}

function directAncestors(id: string, byId: Map<string, Component>): string[] {
  const ancestors: string[] = []
  const visited = new Set<string>()
  const queue = [id]
  while (queue.length > 0) {
    const current = queue.pop()!
    if (visited.has(current)) continue
    visited.add(current)
    const component = byId.get(current)
    if (!component) continue
    if (component.direct && current !== id) ancestors.push(current)
    queue.push(...component.dependents)
  }
  return ancestors.sort()
}

async function findParentUpgrades(
  http: HttpClient,
  input: RemediationInput,
  byId: Map<string, Component>,
  affected: Component[],
  candidates: Map<string, Candidate>,
): Promise<Map<string, ParentUpgrade>> {
  const responsibilities = new Map<string, Component[]>()
  for (const component of affected) {
    if (component.direct || isMalicious(component)) {
      continue
    }
    for (const id of directAncestors(component.id, byId)) {
      responsibilities.set(id, [...(responsibilities.get(id) ?? []), component])
    }
  }
  const ranked = [...responsibilities]
    .sort(([, left], [, right]) => right.length - left.length)
    .slice(0, PARENT_LIMIT)

  const upgrades = new Map<string, ParentUpgrade>()
  await Promise.all(
    ranked.map(async ([id, components]) => {
      const parent = byId.get(id)!
      const minimum = candidates.get(id)?.version ?? parent.version
      let best: ParentUpgrade | null = null
      for (const version of await upgradeOptions(http, parent, minimum)) {
        const upgrade = await simulateUpgrade(http, parent, version, components)
        if (!upgrade || upgrade.clears.size <= (best?.clears.size ?? 0))
          continue
        best = upgrade
        if (upgrade.clears.size === components.length) break
      }
      if (best) upgrades.set(id, best)
    }),
  )
  return upgrades
}

async function upgradeOptions(
  http: HttpClient,
  parent: Component,
  minimum: string,
): Promise<string[]> {
  if (!semver.valid(parent.version) || parent.origin !== "npm") return []
  const outcome = await fetchPackument(http, parent.name)
  if (outcome.status !== "ok") return []
  const versions = Object.keys(outcome.data.versions)
  const latest = outcome.data.tags.latest
  const options = [
    semver.maxSatisfying(versions, `^${parent.version}`),
    latest ?? null,
  ]
  return [
    ...new Set(
      options.filter(
        (version): version is string =>
          version !== null &&
          semver.gt(version, parent.version) &&
          semver.gte(version, minimum),
      ),
    ),
  ].sort(semver.compare)
}

async function simulateUpgrade(
  http: HttpClient,
  parent: Component,
  version: string,
  components: Component[],
): Promise<ParentUpgrade | null> {
  const ranges = new Map<string, Set<string>>()
  try {
    const simulated = await resolveFromRegistry(
      {
        name: "simulation",
        version: null,
        license: null,
        packageManager: "npm",
        resolution: "pending",
        lockfileName: null,
        workspaces: [
          {
            name: "simulation",
            version: null,
            path: ".",
            dependencies: [
              {
                name: parent.name,
                range: version,
                kind: "dependencies",
                packageId: null,
              },
            ],
          },
        ],
        packages: [],
        overrides: {},
        unresolved: [],
      },
      http,
      {
        maximumComponents: SIMULATION_LIMIT,
        onRequirement: (name, range) => {
          const known = ranges.get(name) ?? new Set<string>()
          known.add(range)
          ranges.set(name, known)
        },
      },
    )
    const lookup = await lookupVulnerabilities(http, simulated.packages)
    if (lookup.failedIds.size > 0) return null
    if (lookup.vulnerabilities.has(`${parent.name}@${version}`)) return null
    const vulnerableNames = new Set(
      simulated.packages
        .filter((entry) => lookup.vulnerabilities.has(entry.id))
        .map((entry) => entry.name),
    )
    const previousNames = new Set(components.map((component) => component.name))
    if ([...vulnerableNames].some((name) => !previousNames.has(name)))
      return null

    const cleared = components.filter(
      (component) => !vulnerableNames.has(component.name),
    )
    return {
      version,
      clears: new Set(cleared.map((component) => component.id)),
      needsRefresh: new Set(
        cleared
          .filter((component) =>
            [...(ranges.get(component.name) ?? [])].some((range) =>
              semver.satisfies(component.version, range),
            ),
          )
          .map((component) => component.id),
      ),
    }
  } catch (error) {
    if (http.aborted) throw error
    return null
  }
}

function isMalicious(component: Component): boolean {
  return component.vulnerabilities.some((entry) => entry.malicious)
}

function isNewer(version: string, current: string): boolean {
  return (
    semver.valid(version) !== null &&
    semver.valid(current) !== null &&
    semver.gt(version, current)
  )
}

async function verifyCandidates(
  http: HttpClient,
  initial: Candidate[],
  isPublished: RemediationInput["isPublished"],
): Promise<Map<string, Candidate>> {
  const candidates = new Map(
    initial.map((candidate) => [candidate.component.id, candidate]),
  )
  let pending = initial
  for (
    let round = 0;
    round < VERIFICATION_ROUNDS && pending.length > 0;
    round += 1
  ) {
    const queries = new Map<string, PackageQuery>()
    for (const { component, version } of pending) {
      const id = `${component.name}@${version}`
      queries.set(id, { id, name: component.name, version })
    }
    const lookup = await lookupVulnerabilities(http, [...queries.values()])
    const next: Candidate[] = []
    for (const candidate of pending) {
      const id = `${candidate.component.name}@${candidate.version}`
      if (lookup.failedIds.has(id)) continue
      const remaining = lookup.vulnerabilities.get(id) ?? []
      const further = highestFix(remaining)
      if (remaining.length === 0) {
        candidate.verified = isPublished(
          candidate.component.name,
          candidate.version,
        )
      } else if (further && semver.gt(further, candidate.version)) {
        candidate.version = further
        next.push(candidate)
      }
    }
    pending = next
  }
  return candidates
}

function highestFix(vulnerabilities: Vulnerability[]): string | null {
  return (
    vulnerabilities
      .flatMap((entry) => (entry.fixedIn ? [entry.fixedIn] : []))
      .sort(semver.rcompare)[0] ?? null
  )
}

export function changeBetween(from: string, to: string): VersionChange {
  const current = semver.parse(from)
  const next = semver.parse(to)
  if (!current || !next || semver.eq(current, next)) return "none"
  if (current.major !== next.major) return "major"
  if (current.major === 0 && current.minor !== next.minor) return "major"
  return current.minor !== next.minor ? "minor" : "patch"
}

function collectTargets(
  workspaces: Workspace[],
): Map<string, RemediationTarget[]> {
  const targets = new Map<string, RemediationTarget[]>()
  for (const workspace of workspaces) {
    for (const dependency of workspace.dependencies) {
      if (!dependency.packageId) continue
      const list = targets.get(dependency.packageId) ?? []
      list.push({
        workspaceName: workspace.name,
        workspacePath: workspace.path,
        kind: dependency.kind,
        range: dependency.range,
      })
      targets.set(dependency.packageId, list)
    }
  }
  return targets
}

function describe(ids: string[], byId: Map<string, Component>): string {
  const names = [...new Set(ids.map((id) => byId.get(id)?.name ?? id))]
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
    : names.join(" and ") || "another package"
}

function supportsRefresh(packageManager: PackageManager): boolean {
  return packageManager === "npm" || packageManager === "pnpm"
}

function buildCommands(
  steps: RemediationStep[],
  refreshed: string[],
  packageManager: PackageManager,
): string[] {
  const groups = new Map<
    string,
    { target: RemediationTarget; packages: Set<string> }
  >()
  for (const step of steps) {
    if (step.action !== "upgrade" || !step.toVersion) continue
    for (const target of step.targets) {
      const key = `${target.workspacePath}|${target.kind}`
      const group = groups.get(key) ?? { target, packages: new Set() }
      group.packages.add(`${step.name}@${step.toVersion}`)
      groups.set(key, group)
    }
  }
  const commands = [...groups.values()].map(({ target, packages }) =>
    installCommand(packageManager, target, [...packages]),
  )
  if (refreshed.length > 0) {
    commands.push(
      packageManager === "pnpm"
        ? `pnpm update --recursive --depth Infinity --no-save ${refreshed.join(" ")}`
        : `npm update ${refreshed.join(" ")}`,
    )
  }
  return commands
}

function installCommand(
  packageManager: PackageManager,
  target: RemediationTarget,
  packages: string[],
): string {
  const list = packages.join(" ")
  const isRoot = target.workspacePath === "."
  const flag = {
    dependencies: "",
    devDependencies:
      packageManager === "yarn" || packageManager === "bun"
        ? " --dev"
        : " --save-dev",
    optionalDependencies:
      packageManager === "yarn" || packageManager === "bun"
        ? " --optional"
        : " --save-optional",
  }[target.kind]
  switch (packageManager) {
    case "npm":
      return `npm install${flag}${isRoot ? "" : ` --workspace ${target.workspacePath}`} ${list}`
    case "pnpm":
      return isRoot
        ? `pnpm add${flag} ${list}`
        : `pnpm --filter ./${target.workspacePath} add${flag} ${list}`
    case "yarn":
      return isRoot
        ? `yarn add${flag} ${list}`
        : `yarn workspace ${target.workspaceName} add${flag} ${list}`
    case "bun":
      return `bun add${flag}${isRoot ? "" : ` --cwd ${target.workspacePath}`} ${list}`
  }
}

function buildOverrides(
  steps: RemediationStep[],
  packageManager: PackageManager,
): RemediationPlan["overrides"] {
  const entries = steps.filter(
    (step) => step.action === "override" && step.toVersion,
  )
  if (entries.length === 0) return null
  const supportsVersionSelector =
    packageManager === "npm" || packageManager === "pnpm"
  const overrides = new Map<string, string>()
  for (const step of entries) {
    const key = supportsVersionSelector
      ? `${step.name}@${step.fromVersion}`
      : step.name
    const existing = overrides.get(key)
    if (!existing || semver.gt(step.toVersion!, existing)) {
      overrides.set(key, step.toVersion!)
    }
  }
  const sorted = [...overrides].sort(([left], [right]) =>
    left < right ? -1 : 1,
  )
  if (packageManager === "pnpm") {
    return {
      file: "pnpm-workspace.yaml",
      snippet: [
        "overrides:",
        ...sorted.map(([name, version]) => `  "${name}": "${version}"`),
      ].join("\n"),
      command: "pnpm install",
      note: null,
    }
  }
  return {
    file: "package.json",
    snippet: JSON.stringify(
      {
        [packageManager === "yarn" ? "resolutions" : "overrides"]:
          Object.fromEntries(sorted),
      },
      null,
      2,
    ),
    command:
      packageManager === "npm"
        ? "rm -rf node_modules package-lock.json && npm install"
        : `${packageManager} install`,
    note:
      packageManager === "npm"
        ? "npm ignores new overrides for packages that are already locked, so the lockfile has to be regenerated."
        : null,
  }
}
