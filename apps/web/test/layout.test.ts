import { describe, expect, it } from "vitest"

import { buildAssembly, type AssemblyNode } from "../lib/assembly/layout"

function node(
  id: string,
  dependencies: string[] = [],
  direct = false,
): AssemblyNode {
  return { id, name: id, dependencies, direct, production: true }
}

function fan(count: number): AssemblyNode[] {
  const children = Array.from({ length: count }, (_, index) => `child-${index}`)
  return [node("root", children, true), ...children.map((id) => node(id))]
}

describe("buildAssembly", () => {
  it.each([
    [0, "nut"],
    [2, "ring"],
    [8, "flange"],
    [25, "gear"],
  ] as const)(
    "draws a package that brings %i others as a %s",
    (count, shape) => {
      const { parts } = buildAssembly(fan(count))
      expect(parts.find((part) => part.id === "root")?.shape).toBe(shape)
    },
  )

  it("places every package exactly once, even when it is shared or circular", () => {
    const { parts } = buildAssembly([
      node("a", ["shared"], true),
      node("b", ["shared", "a"], true),
      node("shared", ["deep"]),
      node("deep", ["shared"]),
    ])
    expect(parts.map((part) => part.id).sort()).toEqual([
      "a",
      "b",
      "deep",
      "shared",
    ])
  })

  it("gives the same drawing for any input order", () => {
    const nodes = [...fan(30), node("other", ["child-3"], true)]
    const sorted = (input: AssemblyNode[]) =>
      buildAssembly(input).parts.sort((left, right) =>
        left.id < right.id ? -1 : 1,
      )
    expect(sorted([...nodes].reverse())).toEqual(sorted(nodes))
  })

  it("handles large projects and an empty one", () => {
    const large = Array.from({ length: 3000 }, (_, index) =>
      node(
        `package-${index}`,
        index % 10 === 0
          ? [`package-${index + 1}`, `package-${index + 2}`]
          : index % 10 < 9
            ? [`package-${index + 1}`]
            : [],
        index % 10 === 0,
      ),
    )
    const { parts } = buildAssembly(large)
    expect(parts).toHaveLength(3000)
    expect(
      parts.every((part) =>
        [...part.assembled, ...part.exploded].every(Number.isFinite),
      ),
    ).toBe(true)
    expect(buildAssembly([])).toEqual({ parts: [], shafts: [] })
  })
})
