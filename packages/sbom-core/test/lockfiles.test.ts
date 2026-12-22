import { describe, expect, it } from "vitest"

import { indexGraph, introductionPaths, parseProject } from "../src/index.js"
import { manifest, readFixture } from "./helpers.js"

const FORMATS = [
  ["npm-v3", "npm", 145],
  ["npm-v1", "npm", 145],
  ["pnpm-v9", "pnpm", 148],
  ["pnpm-v6", "pnpm", 148],
  ["yarn-classic", "yarn", 150],
  ["yarn-berry", "yarn", 165],
  ["bun", "bun", 147],
] as const

describe("lockfile formats", () => {
  it.each(FORMATS)(
    "reads every package from %s",
    (fixture, packageManager, count) => {
      const graph = parseProject(readFixture(fixture))
      expect(graph.packageManager).toBe(packageManager)
      expect(graph.resolution).toBe("lockfile")
      expect(graph.packages).toHaveLength(count)
      expect(graph.unresolved).toEqual([])
      expect(graph.workspaces[0]!.dependencies).toHaveLength(6)
    },
  )

  it.each(FORMATS)("keeps scopes and introduction paths in %s", (fixture) => {
    const index = indexGraph(parseProject(readFixture(fixture)))
    expect(index.scope.get("qs@6.7.0")).toBe("production")
    expect(index.scope.get("nanoid@3.1.25")).toBe("development")
    expect(index.direct.has("express@4.17.1")).toBe(true)
    expect(
      introductionPaths(
        "nanoid@3.1.25",
        (id) => index.dependents.get(id) ?? [],
        (id) => index.direct.has(id),
      ),
    ).toEqual([["mocha@9.1.3", "nanoid@3.1.25"]])
  })

  it("reads the project document from a pnpm lockfile with several documents", () => {
    const files = readFixture("pnpm-v9").map((file) =>
      file.path === "pnpm-lock.yaml"
        ? {
            ...file,
            content: `---\nlockfileVersion: '9.0'\nimporters:\n  .:\n    packageManagerDependencies:\n      pnpm:\n        specifier: 12.0.0\n        version: 12.0.0\npackages: {}\n---\n${file.content}`,
          }
        : file,
    )
    expect(parseProject(files).packages).toHaveLength(148)
  })
})

describe("npm workspaces", () => {
  it("resolves nested and hoisted versions per workspace", () => {
    const graph = parseProject([
      {
        path: "package-lock.json",
        content: JSON.stringify({
          lockfileVersion: 3,
          packages: {
            "": { name: "root", workspaces: ["packages/*"] },
            "node_modules/first": { resolved: "packages/first", link: true },
            "node_modules/shared": { version: "2.0.0" },
            "packages/first": {
              name: "first",
              version: "1.0.0",
              dependencies: { shared: "^1.0.0", other: "*" },
            },
            "packages/first/node_modules/shared": { version: "1.0.0" },
            "packages/first/node_modules/other": {
              version: "3.0.0",
              dependencies: { shared: "*" },
            },
            "packages/second": {
              name: "second",
              dependencies: { shared: "^2.0.0", first: "*" },
            },
          },
        }),
      },
    ])
    const [, first, second] = graph.workspaces
    expect(first!.dependencies[0]!.packageId).toBe("shared@1.0.0")
    expect(second!.dependencies.map((entry) => entry.packageId)).toEqual([
      "shared@2.0.0",
      null,
    ])
    expect(
      graph.packages.find((entry) => entry.name === "other")!.dependencies,
    ).toEqual(["shared@1.0.0"])
    expect(graph.unresolved).toEqual([])
  })
})

describe("private and non-registry packages", () => {
  it("records where packages come from", () => {
    const graph = parseProject([
      {
        path: "package-lock.json",
        content: JSON.stringify({
          lockfileVersion: 3,
          packages: {
            "": {
              name: "root",
              dependencies: { internal: "*", forked: "*", open: "*" },
            },
            "node_modules/internal": {
              version: "1.0.0",
              resolved:
                "https://npm.corp.example/internal/-/internal-1.0.0.tgz",
            },
            "node_modules/forked": {
              version: "1.0.0",
              resolved: "git+ssh://git@github.com/some/forked.git#abc",
            },
            "node_modules/open": {
              version: "1.0.0",
              resolved: "https://registry.npmjs.org/open/-/open-1.0.0.tgz",
            },
          },
        }),
      },
    ])
    expect(
      Object.fromEntries(
        graph.packages.map((entry) => [entry.name, entry.origin]),
      ),
    ).toEqual({ internal: "private-registry", forked: "git", open: "npm" })
  })
})

describe("project detection", () => {
  it("finds the project root inside an uploaded folder", () => {
    const files = readFixture("npm-v3").map((file) => ({
      ...file,
      path: `my-shop/${file.path}`,
    }))
    const graph = parseProject([
      ...files,
      manifest("my-shop/node_modules/express/package.json", {
        name: "express",
      }),
    ])
    expect(graph.name).toBe("demo-shop")
    expect(graph.packages).toHaveLength(145)
  })

  it("collects workspace manifests and catalog ranges without a lockfile", () => {
    const graph = parseProject([
      manifest("repo/package.json", {
        name: "repo",
        devDependencies: { turbo: "^2" },
      }),
      manifest("repo/apps/web/package.json", {
        name: "web",
        dependencies: { react: "catalog:", ui: "workspace:*" },
      }),
      manifest("repo/apps/web/examples/package.json", { name: "ignored" }),
      manifest("repo/apps/legacy/package.json", { name: "legacy" }),
      {
        path: "repo/pnpm-workspace.yaml",
        content:
          "packages:\n  - apps/*\n  - '!apps/legacy'\ncatalog:\n  react: ^19.0.0\n",
      },
    ])
    expect(graph.resolution).toBe("pending")
    expect(graph.packageManager).toBe("pnpm")
    expect(graph.workspaces.map((workspace) => workspace.path)).toEqual([
      ".",
      "apps/web",
    ])
    expect(graph.workspaces[1]!.dependencies[0]!.range).toBe("^19.0.0")
  })

  it("reports dependencies the lockfile does not contain", () => {
    const files = readFixture("yarn-classic").map((file) =>
      file.path === "package.json"
        ? manifest("package.json", {
            dependencies: { lodash: "4.17.15", added: "^1.0.0" },
          })
        : file,
    )
    expect(parseProject(files).unresolved.map((entry) => entry.name)).toEqual([
      "added",
    ])
  })

  it.each([
    [[], "no-manifest"],
    [[{ path: "package.json", content: "{ nope" }], "invalid-manifest"],
    [[{ path: "package.json", content: "[]" }], "invalid-manifest"],
    [[{ path: "package.json", content: "{}" }], "no-dependencies"],
    [
      [{ path: "pnpm-lock.yaml", content: "lockfileVersion: 5.4" }],
      "unsupported-lockfile",
    ],
    [
      [{ path: "package-lock.json", content: "<<<<<<< HEAD" }],
      "invalid-lockfile",
    ],
    [[{ path: "yarn.lock", content: "# yarn lockfile v1" }], "no-manifest"],
  ])("explains unusable input %#", (files, code) => {
    expect(() => parseProject(files)).toThrow(expect.objectContaining({ code }))
  })
})
