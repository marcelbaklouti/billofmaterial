import type { GraphPackage, PackageManifest, Workspace } from "../types.js"

export interface WorkspaceManifest {
  path: string
  manifest: PackageManifest
}

export interface LockfileInput {
  content: string
  manifests: WorkspaceManifest[]
}

export interface LockfileResult {
  workspaces: Workspace[]
  packages: GraphPackage[]
}

export const ROOT_PATH = "."

export function isLocalRange(range: string): boolean {
  return /^(workspace:|link:|file:|portal:)/.test(range)
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function asStringRecord(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(asRecord(value)).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  )
}

export function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}
