import type { SourceFile } from "@billofmaterial/sbom-core"

import { IntakeError } from "./intake"

export interface RepositoryReference {
  owner: string
  name: string
  reference: string
  directory: string
}

const ROOT_FILES = [
  "package.json",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "bun.lock",
  "pnpm-workspace.yaml",
  "lerna.json",
]

const LOCKFILES_WITH_WORKSPACES = new Set([
  "pnpm-lock.yaml",
  "package-lock.json",
  "bun.lock",
])

const MANIFEST_LIMIT = 200

export function parseRepository(input: string): RepositoryReference | null {
  const trimmed = input
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "")
    .replace(/^git@github\.com:/i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
  const match =
    /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([\w.-]{1,100}?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/.exec(
      trimmed,
    )
  if (!match) return null
  const directory = (match[4] ?? "").replace(/\/?[^/]+\.(json|yaml|lock)$/, "")
  if (directory.split("/").includes("..")) return null
  return {
    owner: match[1]!,
    name: match[2]!,
    reference: match[3] ?? "HEAD",
    directory,
  }
}

export function describeRepository(repository: RepositoryReference): string {
  const base = `${repository.owner}/${repository.name}`
  if (repository.reference === "HEAD") return base
  return `${base}/tree/${repository.reference}${repository.directory ? `/${repository.directory}` : ""}`
}

export async function fetchRepository(
  repository: RepositoryReference,
  signal: AbortSignal,
): Promise<SourceFile[]> {
  const read = async (path: string): Promise<SourceFile | null> => {
    const location = [
      repository.owner,
      repository.name,
      repository.reference,
      ...(repository.directory ? repository.directory.split("/") : []),
      ...path.split("/"),
    ]
      .map(encodeURIComponent)
      .join("/")
    const response = await fetch(
      `https://raw.githubusercontent.com/${location}`,
      {
        signal,
      },
    )
    if (response.status === 404) return null
    if (!response.ok) {
      throw new IntakeError(
        response.status === 429
          ? "GitHub is limiting requests from your network. Wait a minute, or drop the files here instead."
          : `GitHub answered with status ${response.status}. Try again, or drop the files here instead.`,
      )
    }
    return { path, content: await response.text() }
  }

  const files = (await Promise.all(ROOT_FILES.map(read))).filter(
    (file): file is SourceFile => file !== null,
  )
  const manifest = files.find((file) => file.path === "package.json")
  if (
    !manifest &&
    !files.some((file) => LOCKFILES_WITH_WORKSPACES.has(file.path))
  ) {
    throw new IntakeError(
      `No package.json found in ${describeRepository(repository)}. The repository may be private, or its project may sit in a subfolder. Paste the link to that folder instead.`,
    )
  }

  const listsWorkspaces = files.some((file) =>
    LOCKFILES_WITH_WORKSPACES.has(file.path),
  )
  const hasWorkspaces =
    files.some(
      (file) =>
        file.path === "pnpm-workspace.yaml" || file.path === "lerna.json",
    ) || /"workspaces"\s*:/.test(manifest?.content ?? "")
  if (!listsWorkspaces && hasWorkspaces) {
    const manifests = await listManifests(repository, signal)
    const members = await Promise.all(manifests.map(read))
    files.push(...members.filter((file): file is SourceFile => file !== null))
  }
  return files
}

async function listManifests(
  repository: RepositoryReference,
  signal: AbortSignal,
): Promise<string[]> {
  const response = await fetch(
    `https://api.github.com/repos/${repository.owner}/${repository.name}/git/trees/${encodeURIComponent(repository.reference)}?recursive=1`,
    { signal, headers: { accept: "application/vnd.github+json" } },
  )
  if (!response.ok) {
    throw new IntakeError(
      "This repository has workspaces, but GitHub would not list its files. Drop the project folder here instead.",
    )
  }
  const { tree } = (await response.json()) as {
    tree: Array<{ path: string; type: string }>
  }
  const prefix = repository.directory ? `${repository.directory}/` : ""
  return tree
    .filter(
      (entry) =>
        entry.type === "blob" &&
        entry.path.startsWith(prefix) &&
        entry.path.endsWith("/package.json") &&
        !entry.path.includes("node_modules/"),
    )
    .map((entry) => entry.path.slice(prefix.length))
    .filter((path) => path !== "package.json")
    .slice(0, MANIFEST_LIMIT)
}
