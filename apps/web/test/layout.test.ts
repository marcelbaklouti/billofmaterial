import { describe, expect, it } from "vitest"

import {
  BOLT_HEAD_RADIUS,
  buildAssembly,
  HOLE_RADIUS,
  holePattern,
  SHAFT_RADIUS,
  stationRadius,
  stationShape,
  type AssemblyNode,
  type AssemblyPart,
} from "../lib/assembly/layout"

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
    [1, "bearing"],
    [7, "bearing"],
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
    expect(buildAssembly([])).toEqual({
      parts: [],
      shafts: [],
      labels: [],
    })
  })
})

describe("mechanics", () => {
  const nodes = [
    ...[0, 1, 5, 8, 24, 25, 90].flatMap((count, index) => {
      const children = Array.from(
        { length: count },
        (_, child) => `part-${index}-${child}`,
      )
      return [
        node(`station-${index}`, children, true),
        ...children.map((id) => node(id)),
      ]
    }),
  ]
  const { parts, shafts } = buildAssembly(nodes)
  const stations = parts.filter((part) => part.hole === null)
  const boltsOf = (station: AssemblyPart) =>
    parts.filter((part) =>
      part.id.startsWith(`part-${station.id.split("-")[1]}-`),
    )

  it("gives every part one hole and one bolt for each package it brings", () => {
    for (const station of stations) {
      expect(boltsOf(station)).toHaveLength(station.holes)
      expect(
        holePattern(stationShape(station.holes), station.holes),
      ).toHaveLength(station.holes)
    }
  })

  it("seats every bolt in its own hole and pulls it out in a straight line", () => {
    for (const station of stations) {
      const pattern = holePattern(stationShape(station.holes), station.holes)
      boltsOf(station).forEach((bolt, position) => {
        const { height, depth } = pattern[position]!
        const y =
          height * Math.cos(station.angle) - depth * Math.sin(station.angle)
        const z =
          height * Math.sin(station.angle) + depth * Math.cos(station.angle)
        expect(bolt.assembled[1]).toBeCloseTo(y)
        expect(bolt.assembled[2] - bolt.axis[0]).toBeCloseTo(z)
        expect(bolt.exploded[1]).toBeCloseTo(y)
        expect(bolt.exploded[2] - bolt.axis[1]).toBeCloseTo(z)
        expect(bolt.assembled[0]).toBeCloseTo(
          station.assembled[0] + station.halfLength,
        )
        expect(bolt.exploded[0]).toBeGreaterThan(bolt.hole!)
      })
    }
  })

  it.each([1, 7, 8, 24, 25, 90, 300])(
    "leaves room between %i bolts, the shaft and the rim",
    (count) => {
      const shape = stationShape(count)
      const pattern = holePattern(shape, count)
      for (const [index, first] of pattern.entries()) {
        const distance = Math.hypot(first.height, first.depth)
        expect(distance - BOLT_HEAD_RADIUS).toBeGreaterThan(SHAFT_RADIUS)
        expect(distance + HOLE_RADIUS).toBeLessThan(stationRadius(shape, count))
        for (const second of pattern.slice(index + 1)) {
          expect(
            Math.hypot(
              first.height - second.height,
              first.depth - second.depth,
            ),
          ).toBeGreaterThan(BOLT_HEAD_RADIUS * 2)
        }
      }
    },
  )

  it("keeps every part on its shaft without overlapping its neighbours", () => {
    for (const [key, index] of [
      ["assembled", 0],
      ["exploded", 1],
    ] as const) {
      for (const shaft of shafts) {
        const row = stations
          .filter((part) => part.axis[index] === shaft.axis[index])
          .sort((left, right) => left[key][0] - right[key][0])
        row.forEach((part, position) => {
          expect(part[key][0] - part.halfLength).toBeGreaterThan(shaft[key][0])
          expect(part[key][0] + part.halfLength).toBeLessThan(shaft[key][1])
          const next = row[position + 1]
          if (!next) return
          expect(next[key][0] - next.halfLength).toBeGreaterThan(
            part[key][0] + part.halfLength,
          )
        })
      }
    }
  })
})
