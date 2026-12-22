import { parseAllDocuments } from "yaml"

import { ProjectError } from "../errors.js"
import { GraphBuilder, originFromUrl, splitPackageId } from "../graph.js"
import type { DirectDependency, Workspace } from "../types.js"
import {
  asRecord,
  asString,
  isLocalRange,
  type LockfileInput,
  type LockfileResult,
} from "./shared.js"

export function parsePnpmLockfile(input: LockfileInput): LockfileResult {
  const document = selectProjectDocument(input.content)
  const version = Number.parseFloat(String(document.lockfileVersion ?? "0"))
  if (version < 6) {
    throw new ProjectError(
      "unsupported-lockfile",
      `pnpm-lock.yaml uses format ${String(document.lockfileVersion)}. Run pnpm install with pnpm 8 or later and upload it again.`,
    )
  }

  const builder = new GraphBuilder()
  const metadata = asRecord(document.packages)
  const snapshots = document.snapshots ? asRecord(document.snapshots) : metadata
  const idByKey = new Map<string, string>()

  for (const key of Object.keys(snapshots)) {
    const bareKey = stripPeerSuffix(stripLeadingSlash(key))
    const entry = asRecord(
      metadata[bareKey] ?? metadata[`/${bareKey}`] ?? metadata[key],
    )
    const resolution = asRecord(entry.resolution)
    const { name, version: keyVersion } = splitPackageId(bareKey)
    const tarball = asString(resolution.tarball)
    const repository = asString(resolution.repo)
    const directory = asString(resolution.directory)
    const reference = repository
      ? `git+${repository}`
      : directory
        ? `file:${directory}`
        : (tarball ??
          (/^(https?|git|file|link):/.test(keyVersion) ? keyVersion : null))
    idByKey.set(
      stripLeadingSlash(key),
      builder.add({
        name,
        version: asString(entry.version) ?? keyVersion,
        origin: originFromUrl(reference),
        integrity: asString(resolution.integrity),
        hasInstallScript: entry.requiresBuild === true,
      }),
    )
  }

  const locate = (name: string, reference: string): string | null => {
    if (isLocalRange(reference) && !reference.startsWith("file:")) return null
    const normalized = stripLeadingSlash(reference)
    return (
      idByKey.get(`${name}@${normalized}`) ?? idByKey.get(normalized) ?? null
    )
  }

  for (const [key, raw] of Object.entries(snapshots)) {
    const fromId = idByKey.get(stripLeadingSlash(key))
    if (!fromId) continue
    const entry = asRecord(raw)
    for (const [name, reference] of [
      ...Object.entries(asRecord(entry.dependencies)),
      ...Object.entries(asRecord(entry.optionalDependencies)),
    ]) {
      const target = locate(name, String(reference))
      if (target) builder.connect(fromId, target)
    }
  }

  const importers = document.importers
    ? asRecord(document.importers)
    : { ".": document }
  const manifestByPath = new Map(
    input.manifests.map(({ path, manifest }) => [path, manifest]),
  )
  const workspaces: Workspace[] = Object.entries(importers).map(
    ([path, raw]) => {
      const importer = asRecord(raw)
      const manifest = manifestByPath.get(path)
      const dependencies: DirectDependency[] = []
      for (const kind of [
        "dependencies",
        "optionalDependencies",
        "devDependencies",
      ] as const) {
        for (const [name, value] of Object.entries(asRecord(importer[kind]))) {
          const entry = asRecord(value)
          const reference = asString(entry.version) ?? String(value)
          dependencies.push({
            name,
            range: asString(entry.specifier) ?? reference,
            kind,
            packageId: locate(name, reference),
          })
        }
      }
      return {
        name: manifest?.name ?? (path === "." ? "root" : path),
        version: manifest?.version ?? null,
        path,
        dependencies,
      }
    },
  )
  return { workspaces, packages: builder.build(workspaces) }
}

function selectProjectDocument(content: string): Record<string, unknown> {
  const documents = parseAllDocuments(content)
  const list = Array.isArray(documents) ? documents : []
  if (
    list.some((document) => document.errors.length > 0) ||
    list.length === 0
  ) {
    throw new ProjectError(
      "invalid-lockfile",
      "pnpm-lock.yaml could not be read. It may contain merge conflict markers.",
    )
  }
  return asRecord(list.at(-1)!.toJS({ maxAliasCount: 0 }))
}

function stripLeadingSlash(key: string): string {
  return key.startsWith("/") ? key.slice(1) : key
}

function stripPeerSuffix(key: string): string {
  const suffix = key.indexOf("(")
  return suffix === -1 ? key : key.slice(0, suffix)
}
