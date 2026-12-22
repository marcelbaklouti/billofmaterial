import { describe, expect, it } from "vitest"

import { describeRepository, parseRepository } from "../lib/github"
import { identifyPastedText, IntakeError } from "../lib/intake"

describe("parseRepository", () => {
  it.each([
    ["expressjs/express", "expressjs/express", ""],
    ["https://github.com/vercel/next.js", "vercel/next.js", ""],
    ["github.com/vercel/next.js.git", "vercel/next.js", ""],
    ["git@github.com:vercel/next.js.git", "vercel/next.js", ""],
    [
      "https://github.com/vitejs/vite/tree/main/packages/vite",
      "vitejs/vite/tree/main/packages/vite",
      "packages/vite",
    ],
    [
      "https://github.com/vitejs/vite/blob/main/packages/vite/package.json",
      "vitejs/vite/tree/main/packages/vite",
      "packages/vite",
    ],
    [
      "https://github.com/expressjs/express?tab=readme#top",
      "expressjs/express",
      "",
    ],
  ])("reads %s", (input, description, directory) => {
    const repository = parseRepository(input)!
    expect(describeRepository(repository)).toBe(description)
    expect(repository.directory).toBe(directory)
  })

  it.each([
    "express",
    "",
    "https://example.com/a/b/c",
    "a/b/tree/main/../../secret",
  ])("rejects %s", (input) => {
    expect(parseRepository(input)).toBeNull()
  })
})

describe("identifyPastedText", () => {
  it.each([
    ['{"name":"a","dependencies":{}}', "package.json"],
    ['{"name":"a","lockfileVersion":3,"packages":{}}', "package-lock.json"],
    ['{"lockfileVersion":1,"workspaces":{"":{"name":"a"}},}', "bun.lock"],
    ["lockfileVersion: '9.0'\nimporters: {}", "pnpm-lock.yaml"],
    ["# yarn lockfile v1\n", "yarn.lock"],
    ["__metadata:\n  version: 8", "yarn.lock"],
  ])("recognises %#", (text, path) => {
    expect(identifyPastedText(text).path).toBe(path)
  })

  it("explains text it does not know", () => {
    expect(() => identifyPastedText("hello")).toThrow(IntakeError)
  })
})
