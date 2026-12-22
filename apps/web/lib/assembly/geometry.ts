import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  EdgesGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
  SphereGeometry,
  Vector2,
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import {
  BOLT_HEAD_LENGTH,
  BOLT_HEAD_RADIUS,
  BOLT_SHANK_LENGTH,
  HOLE_RADIUS,
  holePattern,
  NUT_RADIUS,
  SHAFT_RADIUS,
  stationRadius,
  type PartShape,
  type StationShape,
} from "./layout"

const EDGE_ANGLE = 28
const BORE_RADIUS = SHAFT_RADIUS + 0.015
const TOOTH_PITCH = 0.36
const TOOTH_HEIGHT = 0.17
const BEVEL_HOLE_LIMIT = 24

function circlePoints(
  radius: number,
  segments: number,
  centreX = 0,
  centreY = 0,
): Vector2[] {
  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2
    return new Vector2(
      centreX + Math.cos(angle) * radius,
      centreY + Math.sin(angle) * radius,
    )
  })
}

function hole(radius: number, segments = 32, centreX = 0, centreY = 0): Path {
  return new Path(circlePoints(radius, segments, centreX, centreY).reverse())
}

function extrude(
  shape: Shape,
  from: number,
  to: number,
  bevel = 0.02,
): BufferGeometry {
  const depth = to - from - bevel * 2
  const geometry = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 1,
  })
  geometry.translate(0, 0, from + bevel)
  geometry.rotateY(Math.PI / 2)
  return geometry
}

function combine(geometries: BufferGeometry[]): BufferGeometry {
  return mergeGeometries(
    geometries.map((geometry) => {
      const plain = geometry.index ? geometry.toNonIndexed() : geometry
      plain.deleteAttribute("uv")
      return plain
    }),
  )
}

function gearOutline(radius: number): Vector2[] {
  const teeth = Math.max(16, Math.round((2 * Math.PI * radius) / TOOTH_PITCH))
  const root = radius - TOOTH_HEIGHT / 2
  const tip = radius + TOOTH_HEIGHT / 2
  return Array.from({ length: teeth }, (_, tooth) =>
    (
      [
        [root, 0.02],
        [root, 0.24],
        [tip, 0.38],
        [tip, 0.62],
        [root, 0.76],
      ] as const
    ).map(([distance, fraction]) => {
      const angle = ((tooth + fraction) / teeth) * Math.PI * 2
      return new Vector2(Math.cos(angle) * distance, Math.sin(angle) * distance)
    }),
  ).flat()
}

function perforate(shape: Shape, station: StationShape, holes: number): void {
  for (const { height, depth } of holePattern(station, holes)) {
    shape.holes.push(hole(HOLE_RADIUS, 16, -depth, height))
  }
}

function plate(
  station: StationShape,
  holes: number,
  outline: Vector2[],
  bore: number,
  halfLength: number,
): BufferGeometry {
  const shape = new Shape(outline)
  shape.holes.push(hole(bore))
  perforate(shape, station, holes)
  return extrude(
    shape,
    -halfLength,
    halfLength,
    holes <= BEVEL_HOLE_LIMIT ? 0.018 : 0,
  )
}

function collar(radius: number, bore: number, from: number, to: number) {
  const shape = new Shape(circlePoints(radius, 40))
  shape.holes.push(hole(bore))
  return extrude(shape, from, to)
}

function gear(holes: number): BufferGeometry {
  const radius = stationRadius("gear", holes)
  return combine([
    plate("gear", holes, gearOutline(radius), BORE_RADIUS, 0.2),
    collar(0.4, BORE_RADIUS, 0.2, 0.3),
    collar(0.4, BORE_RADIUS, -0.3, -0.2),
  ])
}

function flange(holes: number): BufferGeometry {
  const radius = stationRadius("flange", holes)
  return combine([
    plate("flange", holes, circlePoints(radius, 88), BORE_RADIUS, 0.13),
    collar(0.4, BORE_RADIUS, 0.13, 0.34),
  ])
}

function bearing(holes: number): BufferGeometry {
  const radius = stationRadius("bearing", holes)
  const balls = Array.from({ length: 9 }, (_, index) => {
    const angle = (index / 9) * Math.PI * 2
    const ball = new SphereGeometry(0.078, 14, 10)
    ball.translate(0.04, Math.cos(angle) * 0.385, Math.sin(angle) * 0.385)
    return ball
  })
  return combine([
    plate("bearing", holes, circlePoints(radius, 80), 0.56, 0.17),
    collar(0.54, 0.455, -0.17, 0.2),
    collar(0.315, BORE_RADIUS, -0.17, 0.2),
    ...balls,
  ])
}

function nut(): BufferGeometry {
  const shape = new Shape(circlePoints(NUT_RADIUS, 6))
  shape.holes.push(hole(BORE_RADIUS))
  return combine([
    extrude(shape, -0.15, 0.15, 0.03),
    collar(NUT_RADIUS * 0.78, BORE_RADIUS, 0.15, 0.17),
  ])
}

function bolt(withWasher: boolean): BufferGeometry {
  const washerLength = withWasher ? 0.05 : 0
  const head = extrude(
    new Shape(circlePoints(BOLT_HEAD_RADIUS, 6)),
    washerLength,
    washerLength + BOLT_HEAD_LENGTH - 0.02,
    0.018,
  )
  const shank = new CylinderGeometry(
    HOLE_RADIUS * 0.82,
    HOLE_RADIUS * 0.7,
    BOLT_SHANK_LENGTH,
    16,
  )
  shank.rotateZ(-Math.PI / 2)
  shank.translate(-BOLT_SHANK_LENGTH / 2, 0, 0)
  if (!withWasher) return combine([head, shank])
  const washer = extrude(
    new Shape(circlePoints(BOLT_HEAD_RADIUS * 1.28, 28)),
    0,
    washerLength,
    0.008,
  )
  return combine([head, shank, washer])
}

export interface PartGeometry {
  surface: BufferGeometry
  edges: BufferGeometry
}

export function createPartGeometry(
  shape: PartShape,
  holes: number,
): PartGeometry {
  const surface = {
    gear: () => gear(holes),
    flange: () => flange(holes),
    bearing: () => bearing(holes),
    nut: () => nut(),
    bolt: () => bolt(false),
    "washer-bolt": () => bolt(true),
  }[shape]()
  return { surface, edges: new EdgesGeometry(surface, EDGE_ANGLE) }
}

export function createShaftGeometry(): BufferGeometry {
  const geometry = new CylinderGeometry(SHAFT_RADIUS, SHAFT_RADIUS, 1, 28)
  geometry.rotateZ(-Math.PI / 2)
  return geometry
}

export function createHaloGeometry(): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0,
      ]),
      3,
    ),
  )
  return geometry
}

export function createLeaderGeometry(): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0]), 3),
  )
  return geometry
}
