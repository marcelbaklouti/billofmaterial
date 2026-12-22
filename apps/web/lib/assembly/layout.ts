import type { Component, ProjectGraph } from "@billofmaterial/sbom-core"
import { indexGraph } from "@billofmaterial/sbom-core"

export type PartShape = "gear" | "flange" | "ring" | "nut" | "bolt" | "washer"

export const PART_SHAPES: PartShape[] = [
  "gear",
  "flange",
  "ring",
  "nut",
  "bolt",
  "washer",
]

export type Point = [number, number, number]

export interface AssemblyNode {
  id: string
  name: string
  dependencies: string[]
  direct: boolean
  production: boolean
}

export interface AssemblyPart {
  id: string
  shape: PartShape
  assembled: Point
  exploded: Point
  scale: Point
  angle: number
  turns: number
  delay: number
  radius: number
}

export interface AssemblyShaft {
  assembledStart: Point
  assembledEnd: Point
  explodedStart: Point
  explodedEnd: Point
}

export interface Assembly {
  parts: AssemblyPart[]
  shafts: AssemblyShaft[]
}

interface Station {
  node: AssemblyNode
  children: string[]
  shape: PartShape
  radius: number
  halfThickness: number
  outerRadius: number
  reach: number
}

const GEAR_THRESHOLD = 25
const FLANGE_THRESHOLD = 8
const RING_THRESHOLD = 2
const FASTENER_SPACING = 0.46
const FASTENER_RADIUS = 0.17
const SHAFT_LENGTH_FACTOR = 2.1

export function nodesFromGraph(graph: ProjectGraph): AssemblyNode[] {
  const index = indexGraph(graph)
  return graph.packages.map((entry) => ({
    id: entry.id,
    name: entry.name,
    dependencies: entry.dependencies,
    direct: index.direct.has(entry.id),
    production: index.scope.get(entry.id) === "production",
  }))
}

export function nodesFromComponents(components: Component[]): AssemblyNode[] {
  return components.map((component) => ({
    id: component.id,
    name: component.name,
    dependencies: component.dependencies,
    direct: component.direct,
    production: component.scope === "production",
  }))
}

export function buildAssembly(input: AssemblyNode[]): Assembly {
  const nodes = [...input].sort((left, right) => (left.id < right.id ? -1 : 1))
  const childrenByOwner = assignOwners(nodes)
  const stations = nodes
    .filter((node) => node.direct)
    .map((node) => createStation(node, childrenByOwner.get(node.id) ?? []))

  const rows = [
    ...splitIntoShafts(stations.filter((station) => station.node.production)),
    ...splitIntoShafts(stations.filter((station) => !station.node.production)),
  ]
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const parts: AssemblyPart[] = []
  const shafts: AssemblyShaft[] = []
  let assembledOffset = 0
  let explodedOffset = 0
  let previousAssembled = 0
  let previousExploded = 0

  rows.forEach((row, rowIndex) => {
    const widest = Math.max(...row.map((station) => station.outerRadius))
    const thickest = Math.max(...row.map((station) => station.radius))
    if (rowIndex > 0) {
      explodedOffset += previousExploded + widest + 0.7
      assembledOffset += previousAssembled + thickest + 0.35
    }
    previousExploded = widest
    previousAssembled = thickest
    placeRow(row, assembledOffset, explodedOffset, nodeById, parts, shafts)
  })
  centre(parts, shafts)
  return { parts, shafts }
}

function assignOwners(nodes: AssemblyNode[]): Map<string, string[]> {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const owner = new Map<string, string>()
  const children = new Map<string, string[]>()
  const roots = nodes
    .filter((node) => node.direct)
    .sort((left, right) => Number(right.production) - Number(left.production))
  for (const root of roots) owner.set(root.id, root.id)

  let frontier = roots.map((root) => root.id)
  while (frontier.length > 0) {
    const next: string[] = []
    for (const id of frontier) {
      for (const dependency of byId.get(id)?.dependencies ?? []) {
        if (owner.has(dependency) || !byId.has(dependency)) continue
        const root = owner.get(id)!
        owner.set(dependency, root)
        const list = children.get(root)
        if (list) list.push(dependency)
        else children.set(root, [dependency])
        next.push(dependency)
      }
    }
    frontier = next
  }
  return children
}

function createStation(node: AssemblyNode, children: string[]): Station {
  const count = children.length
  const shape: PartShape =
    count >= GEAR_THRESHOLD
      ? "gear"
      : count >= FLANGE_THRESHOLD
        ? "flange"
        : count >= RING_THRESHOLD
          ? "ring"
          : "nut"
  const radius = Math.min(0.42 + 0.17 * Math.sqrt(count), 2.4)
  const halfThickness = { gear: 0.2, flange: 0.13, ring: 0.2, nut: 0.17 }[
    shape as "gear" | "flange" | "ring" | "nut"
  ]
  const rings = ringRadii(radius, count)
  return {
    node,
    children,
    shape,
    radius,
    halfThickness,
    outerRadius: (rings.at(-1) ?? radius) + FASTENER_RADIUS,
    reach: count === 0 ? 0 : 0.7 + rings.length * 0.16,
  }
}

function ringRadii(stationRadius: number, count: number): number[] {
  const radii: number[] = []
  let radius = Math.max(stationRadius * 0.72, 0.42)
  let remaining = count
  while (remaining > 0) {
    radii.push(radius)
    remaining -= ringCapacity(radius)
    radius += FASTENER_SPACING
  }
  return radii
}

function ringCapacity(radius: number): number {
  return Math.max(3, Math.floor((2 * Math.PI * radius) / FASTENER_SPACING))
}

function splitIntoShafts(stations: Station[]): Station[][] {
  if (stations.length === 0) return []
  const perShaft = Math.max(
    5,
    Math.min(16, Math.ceil(Math.sqrt(stations.length) * SHAFT_LENGTH_FACTOR)),
  )
  const ranked = [...stations].sort(
    (left, right) =>
      right.children.length - left.children.length ||
      (left.node.id < right.node.id ? -1 : 1),
  )
  const rows: Station[][] = []
  for (let index = 0; index < ranked.length; index += perShaft) {
    const row: Station[] = []
    ranked.slice(index, index + perShaft).forEach((station, position) => {
      if (position % 2 === 0) row.push(station)
      else row.unshift(station)
    })
    rows.push(row)
  }
  return rows
}

function placeRow(
  row: Station[],
  assembledOffset: number,
  explodedOffset: number,
  nodeById: Map<string, AssemblyNode>,
  parts: AssemblyPart[],
  shafts: AssemblyShaft[],
): void {
  let assembledX = 0
  let explodedX = 0
  const assembledPositions: number[] = []
  const explodedPositions: number[] = []
  row.forEach((station, index) => {
    const previous = row[index - 1]
    if (previous) {
      assembledX += previous.halfThickness + station.halfThickness + 0.04
      explodedX += Math.max(
        0.95,
        previous.halfThickness + previous.reach + station.halfThickness + 0.45,
        (previous.outerRadius + station.outerRadius) * 0.42,
      )
    }
    assembledPositions.push(assembledX)
    explodedPositions.push(explodedX)
  })
  const assembledShift = assembledX / 2
  const explodedShift = explodedX / 2

  row.forEach((station, index) => {
    const seed = hash(station.node.id)
    const assembledCentre = assembledPositions[index]! - assembledShift
    const explodedCentre = explodedPositions[index]! - explodedShift
    const delay = row.length < 2 ? 0 : Math.abs(index / (row.length - 1) - 0.5)
    parts.push({
      id: station.node.id,
      shape: station.shape,
      assembled: [assembledCentre, 0, assembledOffset],
      exploded: [explodedCentre, 0, explodedOffset],
      scale: [station.halfThickness, station.radius, station.radius],
      angle: seed * Math.PI * 2,
      turns: station.shape === "nut" ? 0.5 : 0.08,
      delay: 0.5 - delay,
      radius: station.radius,
    })

    let placed = 0
    ringRadii(station.radius, station.children.length).forEach(
      (radius, ring) => {
        const capacity = Math.min(
          ringCapacity(radius),
          station.children.length - placed,
        )
        for (let slot = 0; slot < capacity; slot += 1) {
          const id = station.children[placed]!
          placed += 1
          const angle =
            ((slot + (ring % 2) * 0.5) / capacity) * Math.PI * 2 + seed
          const isLeaf = (nodeById.get(id)?.dependencies.length ?? 0) === 0
          const assembledRadius = Math.min(
            radius,
            station.radius * (0.55 + (0.35 * (ring + 1)) / (ring + 2)),
          )
          const depthOffset = station.halfThickness + 0.5 + ring * 0.16
          parts.push({
            id,
            shape: isLeaf ? "bolt" : "washer",
            assembled: [
              assembledCentre + station.halfThickness * 0.8,
              Math.cos(angle) * assembledRadius,
              assembledOffset + Math.sin(angle) * assembledRadius,
            ],
            exploded: [
              explodedCentre + depthOffset,
              Math.cos(angle) * radius,
              explodedOffset + Math.sin(angle) * radius,
            ],
            scale: isLeaf ? [0.26, 0.13, 0.13] : [0.07, 0.17, 0.17],
            angle: hash(id) * Math.PI * 2,
            turns: isLeaf ? 2 : 0.6,
            delay: 0.5 - delay + 0.12 + ring * 0.05,
            radius: FASTENER_RADIUS,
          })
        }
      },
    )
  })

  const last = row.at(-1)!
  shafts.push({
    assembledStart: [-assembledShift - 0.8, 0, assembledOffset],
    assembledEnd: [assembledShift + 0.8, 0, assembledOffset],
    explodedStart: [-explodedShift - 1.1, 0, explodedOffset],
    explodedEnd: [explodedShift + last.reach + 1.1, 0, explodedOffset],
  })
}

function centre(parts: AssemblyPart[], shafts: AssemblyShaft[]): void {
  for (const key of ["assembled", "exploded"] as const) {
    const depths = parts.map((part) => part[key][2])
    if (depths.length === 0) return
    let minimum = Number.POSITIVE_INFINITY
    let maximum = Number.NEGATIVE_INFINITY
    for (const depth of depths) {
      minimum = Math.min(minimum, depth)
      maximum = Math.max(maximum, depth)
    }
    const shift = (minimum + maximum) / 2
    for (const part of parts) part[key][2] -= shift
    for (const shaft of shafts) {
      shaft[`${key}Start`][2] -= shift
      shaft[`${key}End`][2] -= shift
    }
  }
}

function hash(value: string): number {
  let state = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    state = Math.imul(state ^ value.charCodeAt(index), 16777619)
  }
  return ((state >>> 0) % 10_000) / 10_000
}
