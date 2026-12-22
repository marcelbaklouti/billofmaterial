import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { collectProjectFiles } from "../src/files.js"

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "billofmaterial-"))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

async function write(path: string): Promise<void> {
  const target = join(directory, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, "{}")
}

describe("collectProjectFiles", () => {
  it("collects manifests and root lockfiles without touching installed packages", async () => {
    await Promise.all(
      [
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        "apps/web/package.json",
        "apps/web/pnpm-lock.yaml",
        "apps/web/src/index.ts",
        "node_modules/react/package.json",
        "apps/web/.next/package.json",
      ].map(write),
    )
    const files = await collectProjectFiles(directory)
    expect(files.map((file) => file.path)).toEqual([
      "apps/web/package.json",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
    ])
  })

  it("explains a missing directory", async () => {
    await expect(
      collectProjectFiles(join(directory, "missing")),
    ).rejects.toThrow("is not a directory")
  })
})
