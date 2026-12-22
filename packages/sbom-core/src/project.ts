import { parse as parseYaml } from "yaml"

import { ProjectError } from "./errors.js"
import { manifestDependencies } from "./graph.js"
import { LOCKFILE_FORMATS, type LockfileFormat } from "./lockfiles/index.js"
import {
  asRecord,
  asStringRecord,
  isLocalRange,
  ROOT_PATH,
  type WorkspaceManifest,
} from "./lockfiles/shared.js"
import type {
  PackageManager,
  PackageManifest,
  ProjectGraph,
  SourceFile,
  Workspace,
} from "./types.js"

const WORKSPACE_FILES = ["pnpm-workspace.yaml", "lerna.json"]

const RELEVANT_FILES = new Set([
  "package.json",
  ...WORKSPACE_FILES,
  ...LOCKFILE_FORMATS.map((format) => format.fileName),
])

const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  "dist",
  "build",
  "coverage",
])

export function isRelevantFile(path: string): boolean {
  const segments = path.replaceAll("\\", "/").split("/")
  const fileName = segments.pop() ?? ""
  return (
    RELEVANT_FILES.has(fileName) &&
    !segments.some((segment) => IGNORED_DIRECTORIES.has(segment))
  )
}

export function isIgnoredDirectory(name: string): boolean {
  return IGNORED_DIRECTORIES.has(name)
}

export function parseProject(sources: SourceFile[]): ProjectGraph {
  const files = relocateToProjectRoot(
    sources
      .map((file) => ({
        ...file,
        path: file.path.replaceAll("\\", "/").replace(/^\.?\//, ""),
      }))
      .filter((file) => isRelevantFile(file.path)),
  )
  const manifests = readManifests(files)
  const root = manifests.find((entry) => entry.path === ROOT_PATH)?.manifest
  const lockfile = selectLockfile(files, root)

  if (!root && !lockfile) {
    throw new ProjectError(
      "no-manifest",
      "No package.json or lockfile found. Add the package.json from your project root.",
    )
  }
  if (!root && lockfile?.format.packageManager === "yarn") {
    throw new ProjectError(
      "no-manifest",
      "yarn.lock does not list direct dependencies. Add the package.json next to it.",
    )
  }

  const patterns = workspacePatterns(files, root)
  const members = manifests.filter(
    (entry) =>
      entry.path === ROOT_PATH || matchesWorkspace(entry.path, patterns),
  )

  const graph: ProjectGraph = {
    name: root?.name ?? "project",
    version: root?.version ?? null,
    license: typeof root?.license === "string" ? root.license : null,
    packageManager:
      lockfile?.format.packageManager ?? declaredPackageManager(root, files),
    resolution: lockfile ? "lockfile" : "pending",
    lockfileName: lockfile?.format.fileName ?? null,
    workspaces: [],
    packages: [],
    overrides: readOverrides(root),
    unresolved: [],
  }

  if (lockfile) {
    const result = lockfile.format.parse({
      content: lockfile.content,
      manifests: members,
    })
    graph.workspaces = result.workspaces
    graph.packages = result.packages
    const rootWorkspace = result.workspaces.find(
      (workspace) => workspace.path === ROOT_PATH,
    )
    if (!root && rootWorkspace && rootWorkspace.name !== "root") {
      graph.name = rootWorkspace.name
      graph.version = rootWorkspace.version
    }
    graph.unresolved = findUnlocked(result.workspaces)
  } else {
    const catalogs = readCatalogs(files, root)
    graph.workspaces = members.map((entry) => pendingWorkspace(entry, catalogs))
  }

  if (
    graph.workspaces.every((workspace) => workspace.dependencies.length === 0)
  ) {
    throw new ProjectError(
      "no-dependencies",
      "This project declares no dependencies, so there is nothing to list.",
    )
  }
  return graph
}

function relocateToProjectRoot(files: SourceFile[]): SourceFile[] {
  const depthOf = (path: string) => path.split("/").length
  const shallowest = (candidates: SourceFile[]) =>
    [...candidates].sort(
      (left, right) => depthOf(left.path) - depthOf(right.path),
    )[0]
  const isManifest = (file: SourceFile) =>
    /(^|\/)package\.json$/.test(file.path)
  const lockfile = shallowest(files.filter((file) => isLockfilePath(file.path)))
  const manifest = shallowest(files.filter(isManifest))
  const anchor =
    lockfile && (!manifest || depthOf(lockfile.path) <= depthOf(manifest.path))
      ? lockfile
      : manifest
  if (!anchor) return files
  const prefix = anchor.path.slice(0, anchor.path.lastIndexOf("/") + 1)
  if (!prefix) return files
  return files
    .filter((file) => file.path.startsWith(prefix))
    .map((file) => ({ ...file, path: file.path.slice(prefix.length) }))
}

function isLockfilePath(path: string): boolean {
  const fileName = path.slice(path.lastIndexOf("/") + 1)
  return LOCKFILE_FORMATS.some((format) => format.fileName === fileName)
}

function readManifests(files: SourceFile[]): WorkspaceManifest[] {
  return files.flatMap((file) => {
    if (!/(^|\/)package\.json$/.test(file.path)) return []
    const directory = file.path.slice(
      0,
      Math.max(0, file.path.lastIndexOf("/")),
    )
    let parsed: unknown
    try {
      parsed = JSON.parse(file.content.replace(/^\uFEFF/, ""))
    } catch (error) {
      throw new ProjectError(
        "invalid-manifest",
        `${file.path} is not valid JSON: ${error instanceof Error ? error.message : "unknown error"}`,
      )
    }
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      throw new ProjectError(
        "invalid-manifest",
        `${file.path} must contain a JSON object.`,
      )
    }
    return [
      { path: directory || ROOT_PATH, manifest: parsed as PackageManifest },
    ]
  })
}

function selectLockfile(
  files: SourceFile[],
  root: PackageManifest | undefined,
): { format: LockfileFormat; content: string } | null {
  const available = LOCKFILE_FORMATS.flatMap((format) => {
    const file = files.find((candidate) => candidate.path === format.fileName)
    return file ? [{ format, content: file.content }] : []
  })
  const declared = root?.packageManager?.split("@")[0]
  return (
    available.find((entry) => entry.format.packageManager === declared) ??
    available[0] ??
    null
  )
}

function declaredPackageManager(
  root: PackageManifest | undefined,
  files: SourceFile[],
): PackageManager {
  const declared = root?.packageManager?.split("@")[0]
  if (declared === "pnpm" || declared === "yarn" || declared === "bun") {
    return declared
  }
  return files.some((file) => file.path === "pnpm-workspace.yaml")
    ? "pnpm"
    : "npm"
}

function readWorkspaceYaml(files: SourceFile[]): Record<string, unknown> {
  const file = files.find(
    (candidate) => candidate.path === "pnpm-workspace.yaml",
  )
  if (!file) return {}
  try {
    return asRecord(parseYaml(file.content, { maxAliasCount: 0 }))
  } catch {
    throw new ProjectError(
      "invalid-manifest",
      "pnpm-workspace.yaml is not valid YAML.",
    )
  }
}

function workspacePatterns(
  files: SourceFile[],
  root: PackageManifest | undefined,
): string[] {
  const declared = Array.isArray(root?.workspaces)
    ? root.workspaces
    : (root?.workspaces?.packages ?? [])
  const pnpm = readWorkspaceYaml(files).packages
  const lernaFile = files.find((file) => file.path === "lerna.json")
  let lerna: unknown = []
  if (lernaFile) {
    try {
      lerna = asRecord(JSON.parse(lernaFile.content)).packages
    } catch {
      throw new ProjectError(
        "invalid-manifest",
        "lerna.json is not valid JSON.",
      )
    }
  }
  return [
    ...declared,
    ...(Array.isArray(pnpm) ? pnpm : []),
    ...(Array.isArray(lerna) ? lerna : []),
  ].filter((pattern): pattern is string => typeof pattern === "string")
}

export function matchesWorkspace(path: string, patterns: string[]): boolean {
  let matched = false
  for (const pattern of patterns) {
    const negated = pattern.startsWith("!")
    if (globToExpression(negated ? pattern.slice(1) : pattern).test(path)) {
      matched = !negated
    }
  }
  return matched
}

function globToExpression(pattern: string): RegExp {
  const normalized = pattern.replace(/^\.?\//, "").replace(/\/+$/, "")
  const expression = normalized
    .split("/")
    .map((segment) =>
      segment === "**"
        ? "(?:[^/]+/)*[^/]+"
        : segment
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*+/g, "[^/]*")
            .replace(/\?/g, "[^/]"),
    )
    .join("/")
  return new RegExp(`^${expression}$`)
}

type Catalogs = Record<string, Record<string, string>>

function readCatalogs(
  files: SourceFile[],
  root: PackageManifest | undefined,
): Catalogs {
  const catalogs: Catalogs = {}
  for (const source of [
    asRecord(root),
    asRecord(root?.workspaces),
    readWorkspaceYaml(files),
  ]) {
    for (const [name, entries] of Object.entries(asRecord(source.catalogs))) {
      catalogs[name] = { ...catalogs[name], ...asStringRecord(entries) }
    }
    if (source.catalog) {
      catalogs.default = {
        ...catalogs.default,
        ...asStringRecord(source.catalog),
      }
    }
  }
  return catalogs
}

function pendingWorkspace(
  { path, manifest }: WorkspaceManifest,
  catalogs: Catalogs,
): Workspace {
  return {
    name: manifest.name ?? path,
    version: manifest.version ?? null,
    path,
    dependencies: manifestDependencies(manifest).map((dependency) => {
      const catalogName = dependency.range.startsWith("catalog:")
        ? dependency.range.slice("catalog:".length).trim() || "default"
        : null
      return {
        ...dependency,
        range: catalogName
          ? (catalogs[catalogName]?.[dependency.name] ?? dependency.range)
          : dependency.range,
        packageId: null,
      }
    }),
  }
}

function readOverrides(
  root: PackageManifest | undefined,
): Record<string, string> {
  const source = asRecord(root)
  return {
    ...asStringRecord(source.resolutions),
    ...asStringRecord(source.overrides),
    ...asStringRecord(asRecord(source.pnpm).overrides),
  }
}

function findUnlocked(workspaces: Workspace[]): ProjectGraph["unresolved"] {
  const memberNames = new Set(workspaces.map((workspace) => workspace.name))
  const unlocked = new Map<string, ProjectGraph["unresolved"][number]>()
  for (const workspace of workspaces) {
    for (const dependency of workspace.dependencies) {
      if (
        dependency.packageId ||
        memberNames.has(dependency.name) ||
        isLocalRange(dependency.range)
      ) {
        continue
      }
      unlocked.set(`${dependency.name}@${dependency.range}`, {
        name: dependency.name,
        version: dependency.range,
        reason:
          "Declared in package.json but missing from the lockfile. The lockfile may be out of date.",
        category: "unsupported",
      })
    }
  }
  return [...unlocked.values()]
}
