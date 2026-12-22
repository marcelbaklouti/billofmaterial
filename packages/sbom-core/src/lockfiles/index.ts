import type { PackageManager } from "../types.js"
import { parseBunLockfile } from "./bun.js"
import { parseNpmLockfile } from "./npm.js"
import { parsePnpmLockfile } from "./pnpm.js"
import type { LockfileInput, LockfileResult } from "./shared.js"
import { parseYarnLockfile } from "./yarn.js"

export interface LockfileFormat {
  fileName: string
  packageManager: PackageManager
  parse: (input: LockfileInput) => LockfileResult
}

export const LOCKFILE_FORMATS: LockfileFormat[] = [
  {
    fileName: "pnpm-lock.yaml",
    packageManager: "pnpm",
    parse: parsePnpmLockfile,
  },
  {
    fileName: "package-lock.json",
    packageManager: "npm",
    parse: parseNpmLockfile,
  },
  {
    fileName: "npm-shrinkwrap.json",
    packageManager: "npm",
    parse: parseNpmLockfile,
  },
  { fileName: "yarn.lock", packageManager: "yarn", parse: parseYarnLockfile },
  { fileName: "bun.lock", packageManager: "bun", parse: parseBunLockfile },
]
