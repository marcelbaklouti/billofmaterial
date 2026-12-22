import type { Component, ProjectGraph } from "@billofmaterial/sbom-core"
import { indexGraph } from "@billofmaterial/sbom-core"

export type StationShape = "gear" | "flange" | "bearing" | "nut"

export type FastenerShape = "bolt" | "washer-bolt"

export type PartShape = StationShape | FastenerShape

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
  holes: number
  assembled: Point
  exploded: Point
  halfLength: number
  radius: number
  angle: number
  turns: number
  delay: number
  axis: [number, number]
  spin: number
  hole: number | null
}

export interface AssemblyShaft {
  assembled: [number, number]
  exploded: [number, number]
  axis: [number, number]
}

export interface AssemblyLabel {
  text: string
  assembled: Point
  exploded: Point
}

export interface Assembly {
  parts: AssemblyPart[]
  shafts: AssemblyShaft[]
  labels: AssemblyLabel[]
}

export interface HolePosition {
  height: number
  depth: number
  circle: number
}

interface Station {
  node: AssemblyNode
  children: string[]
  shape: StationShape
  radius: number
  halfLength: number
}

export const SHAFT_RADIUS = 0.17
export const HOLE_RADIUS = 0.1
export const BOLT_HEAD_RADIUS = 0.17
export const BOLT_HEAD_LENGTH = 0.14
export const BOLT_SHANK_LENGTH = 0.36
export const NUT_RADIUS = 0.42

const HOLE_PITCH = 0.42
const FIRST_CIRCLE: Record<StationShape, number> = {
  gear: 0.68,
  flange: 0.68,
  bearing: 0.78,
  nut: 0,
}
const HALF_LENGTH: Record<StationShape, number> = {
  gear: 0.24,
  flange: 0.15,
  bearing: 0.2,
  nut: 0.17,
}
const GEAR_THRESHOLD = 25
const FLANGE_THRESHOLD = 8
const RIM = 0.3
const PULL_DISTANCE = 0.62
const SHAFT_LENGTH_FACTORS = [2.8, 4, 5.6, 8, 11]
const PREFERRED_PROPORTION = 1.6
const MINIMUM_PER_SHAFT = 5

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

export function stationShape(holes: number): StationShape {
  if (holes >= GEAR_THRESHOLD) return "gear"
  if (holes >= FLANGE_THRESHOLD) return "flange"
  return holes > 0 ? "bearing" : "nut"
}

export function holePattern(
  shape: StationShape,
  holes: number,
): HolePosition[] {
  const positions: HolePosition[] = []
  let circle = 0
  let radius = FIRST_CIRCLE[shape]
  while (positions.length < holes) {
    const capacity = Math.max(
      3,
      Math.floor((2 * Math.PI * radius) / HOLE_PITCH),
    )
    const remaining = holes - positions.length
    const count = Math.min(capacity, remaining)
    for (let slot = 0; slot < count; slot += 1) {
      const angle = ((slot + (circle % 2) * 0.5) / count) * Math.PI * 2
      positions.push({
        height: Math.cos(angle) * radius,
        depth: Math.sin(angle) * radius,
        circle,
      })
    }
    circle += 1
    radius += HOLE_PITCH
  }
  return positions
}

export function stationRadius(shape: StationShape, holes: number): number {
  if (shape === "nut") return NUT_RADIUS
  const circles = (holePattern(shape, holes).at(-1)?.circle ?? 0) + 1
  return FIRST_CIRCLE[shape] + (circles - 1) * HOLE_PITCH + RIM
}

export function buildAssembly(input: AssemblyNode[]): Assembly {
  const nodes = [...input].sort((left, right) => (left.id < right.id ? -1 : 1))
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const childrenByOwner = assignOwners(nodes)
  const stations = nodes
    .filter((node) => node.direct)
    .map((node) => createStation(node, childrenByOwner.get(node.id) ?? []))

  const candidates = SHAFT_LENGTH_FACTORS.map((factor) =>
    arrange(stations, nodeById, factor),
  )
  const distanceFromPreferred = (assembly: Assembly) =>
    Math.abs(Math.log(proportion(assembly) / PREFERRED_PROPORTION))
  return candidates.reduce((best, candidate) =>
    distanceFromPreferred(candidate) < distanceFromPreferred(best) - 0.05
      ? candidate
      : best,
  )
}

function proportion({ parts, shafts }: Assembly): number {
  if (shafts.length === 0) return PREFERRED_PROPORTION
  let length = 0
  let minimum = Number.POSITIVE_INFINITY
  let maximum = Number.NEGATIVE_INFINITY
  for (const { exploded } of shafts) {
    length = Math.max(length, exploded[1] - exploded[0])
  }
  for (const part of parts) {
    minimum = Math.min(minimum, part.axis[1] - part.radius)
    maximum = Math.max(maximum, part.axis[1] + part.radius)
  }
  return length / (maximum - minimum)
}

function arrange(
  stations: Station[],
  nodeById: Map<string, AssemblyNode>,
  factor: number,
): Assembly {
  const assembly: Assembly = { parts: [], shafts: [], labels: [] }
  const groups = [
    {
      text: "Production",
      stations: stations.filter((station) => station.node.production),
    },
    {
      text: "Development",
      stations: stations.filter((station) => !station.node.production),
    },
  ]
  let assembledDepth = 0
  let explodedDepth = 0
  let previousRadius = 0
  for (const group of groups) {
    splitIntoShafts(group.stations, factor).forEach((row, rowIndex) => {
      const radius = Math.max(...row.map((station) => station.radius))
      if (assembly.shafts.length > 0) {
        const separation = rowIndex === 0 ? 1.4 : 0.6
        assembledDepth += previousRadius + radius + separation * 0.35
        explodedDepth += previousRadius + radius + separation
      }
      previousRadius = radius
      const direction = assembly.shafts.length % 2 === 0 ? 1 : -1
      placeRow(
        row,
        [assembledDepth, explodedDepth],
        direction,
        nodeById,
        assembly,
        rowIndex === 0 ? group.text : null,
      )
    })
  }
  centre(assembly)
  return assembly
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
  const shape = stationShape(children.length)
  return {
    node,
    children,
    shape,
    radius: stationRadius(shape, children.length),
    halfLength: HALF_LENGTH[shape],
  }
}

function splitIntoShafts(stations: Station[], factor: number): Station[][] {
  if (stations.length === 0) return []
  const perShaft = Math.max(
    MINIMUM_PER_SHAFT,
    Math.ceil(Math.sqrt(stations.length) * factor),
  )
  const shaftCount = Math.ceil(stations.length / perShaft)
  const ranked = [...stations].sort(
    (left, right) =>
      right.children.length - left.children.length ||
      (left.node.id < right.node.id ? -1 : 1),
  )
  const rows = Array.from({ length: shaftCount }, (): Station[] => [])
  ranked.forEach((station, position) => {
    const row = rows[position % shaftCount]!
    if (row.length % 2 === 0) row.push(station)
    else row.unshift(station)
  })
  return rows
}

function placeRow(
  row: Station[],
  axis: [number, number],
  direction: number,
  nodeById: Map<string, AssemblyNode>,
  assembly: Assembly,
  label: string | null,
): void {
  const assembledPositions: number[] = []
  const explodedPositions: number[] = []
  let assembledX = 0
  let explodedX = 0
  row.forEach((station, index) => {
    const previous = row[index - 1]
    if (previous) {
      const lengths = previous.halfLength + station.halfLength
      const hasBolts = previous.children.length > 0
      assembledX += lengths + (hasBolts ? BOLT_HEAD_LENGTH + 0.03 : 0.03)
      explodedX +=
        lengths +
        Math.max(
          hasBolts
            ? PULL_DISTANCE + BOLT_SHANK_LENGTH + BOLT_HEAD_LENGTH + 0.3
            : 0.38,
          Math.min(previous.radius, station.radius) * 0.8,
        )
    }
    assembledPositions.push(assembledX)
    explodedPositions.push(explodedX)
  })
  const assembledShift = assembledX / 2
  const explodedShift = explodedX / 2

  row.forEach((station, index) => {
    const seed = hash(station.node.id) * Math.PI * 2
    const assembledCentre = assembledPositions[index]! - assembledShift
    const explodedCentre = explodedPositions[index]! - explodedShift
    const offset =
      row.length < 2 ? 0.5 : Math.abs(index / (row.length - 1) - 0.5)
    const delay = 0.5 - offset
    const spin = station.shape === "bearing" ? 0 : direction
    assembly.parts.push({
      id: station.node.id,
      shape: station.shape,
      holes: station.children.length,
      assembled: [assembledCentre, 0, axis[0]],
      exploded: [explodedCentre, 0, axis[1]],
      halfLength: station.halfLength,
      radius: station.radius,
      angle: seed,
      turns: station.shape === "nut" ? 1.5 * Math.sign(explodedCentre || 1) : 0,
      delay,
      axis: [...axis],
      spin,
      hole: null,
    })

    const cosine = Math.cos(seed)
    const sine = Math.sin(seed)
    holePattern(station.shape, station.children.length).forEach(
      ({ height, depth, circle }, position) => {
        const id = station.children[position]!
        const y = height * cosine - depth * sine
        const z = height * sine + depth * cosine
        const face = station.halfLength
        const needsMore = (nodeById.get(id)?.dependencies.length ?? 0) > 0
        assembly.parts.push({
          id,
          shape: needsMore ? "washer-bolt" : "bolt",
          holes: 0,
          assembled: [assembledCentre + face, y, axis[0] + z],
          exploded: [
            explodedCentre + face + PULL_DISTANCE + BOLT_SHANK_LENGTH,
            y,
            axis[1] + z,
          ],
          halfLength: (BOLT_SHANK_LENGTH + BOLT_HEAD_LENGTH) / 2,
          radius: BOLT_HEAD_RADIUS,
          angle: hash(id) * Math.PI * 2,
          turns: 2.5,
          delay: delay + 0.16 + circle * 0.05,
          axis: [...axis],
          spin,
          hole: explodedCentre + face,
        })
      },
    )
  })

  const last = row.at(-1)!
  const tail =
    last.children.length > 0
      ? PULL_DISTANCE + BOLT_SHANK_LENGTH + BOLT_HEAD_LENGTH + 0.3
      : 0.35
  const shaft: AssemblyShaft = {
    assembled: [-assembledShift - 0.5, assembledShift + 0.5],
    exploded: [-explodedShift - 0.7, explodedShift + tail + 0.4],
    axis: [...axis],
  }
  assembly.shafts.push(shaft)
  if (label) {
    assembly.labels.push({
      text: label,
      assembled: [shaft.assembled[0], 0, axis[0]],
      exploded: [shaft.exploded[0], 0, axis[1]],
    })
  }
}

function centre({ parts, shafts, labels }: Assembly): void {
  for (const [key, index] of [
    ["assembled", 0],
    ["exploded", 1],
  ] as const) {
    let minimum = Number.POSITIVE_INFINITY
    let maximum = Number.NEGATIVE_INFINITY
    for (const part of parts) {
      if (part.hole !== null) continue
      minimum = Math.min(minimum, part.axis[index] - part.radius)
      maximum = Math.max(maximum, part.axis[index] + part.radius)
    }
    if (!Number.isFinite(minimum)) return
    const shift = (minimum + maximum) / 2
    for (const part of parts) {
      part[key][2] -= shift
      part.axis[index] -= shift
    }
    for (const shaft of shafts) shaft.axis[index] -= shift
    for (const label of labels) label[key][2] -= shift
  }
}

function hash(value: string): number {
  let state = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    state = Math.imul(state ^ value.charCodeAt(index), 16777619)
  }
  return ((state >>> 0) % 10_000) / 10_000
}
