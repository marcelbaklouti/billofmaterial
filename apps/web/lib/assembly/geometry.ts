import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  EdgesGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
} from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import type { PartShape } from "./layout"

const EDGE_ANGLE = 28

function circle(radius: number): Path {
  const path = new Path()
  path.absarc(0, 0, radius, 0, Math.PI * 2, true)
  return path
}

function polygon(sides: number, radius: number): Shape {
  const shape = new Shape()
  for (let index = 0; index < sides; index += 1) {
    const angle = (index / sides) * Math.PI * 2
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (index === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return shape
}

function disc(radius: number): Shape {
  const shape = new Shape()
  shape.absarc(0, 0, radius, 0, Math.PI * 2, false)
  return shape
}

function toothedWheel(teeth: number): Shape {
  const shape = new Shape()
  const root = 0.86
  for (let tooth = 0; tooth < teeth; tooth += 1) {
    const start = (tooth / teeth) * Math.PI * 2
    const step = (Math.PI * 2) / teeth
    const corners: Array<[number, number]> = [
      [root, 0],
      [root, 0.22],
      [1, 0.36],
      [1, 0.64],
      [root, 0.78],
    ]
    for (const [radius, fraction] of corners) {
      const angle = start + step * fraction
      const x = Math.cos(angle) * radius
      const y = Math.sin(angle) * radius
      if (tooth === 0 && fraction === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    }
  }
  shape.closePath()
  return shape
}

function extrude(shape: Shape, halfLength = 1, bevel = 0.03): BufferGeometry {
  const geometry = new ExtrudeGeometry(shape, {
    depth: 2 * halfLength,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel * 3,
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 40,
  })
  geometry.translate(0, 0, -halfLength)
  geometry.rotateY(Math.PI / 2)
  geometry.deleteAttribute("uv")
  return geometry
}

function combine(geometries: BufferGeometry[]): BufferGeometry {
  const prepared = geometries.map((geometry) => {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry
    plain.deleteAttribute("uv")
    return plain
  })
  return mergeGeometries(prepared)
}

function gear(): BufferGeometry {
  const wheel = toothedWheel(28)
  wheel.holes.push(circle(0.16))
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2
    const hole = new Path()
    hole.absarc(
      Math.cos(angle) * 0.52,
      Math.sin(angle) * 0.52,
      0.13,
      0,
      Math.PI * 2,
      true,
    )
    wheel.holes.push(hole)
  }
  const hub = disc(0.3)
  hub.holes.push(circle(0.16))
  return combine([extrude(wheel, 0.8, 0.012), extrude(hub, 1.5)])
}

function flange(): BufferGeometry {
  const plate = disc(1)
  plate.holes.push(circle(0.2))
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2
    const hole = new Path()
    hole.absarc(
      Math.cos(angle) * 0.78,
      Math.sin(angle) * 0.78,
      0.08,
      0,
      Math.PI * 2,
      true,
    )
    plate.holes.push(hole)
  }
  const collar = disc(0.46)
  collar.holes.push(circle(0.2))
  return combine([extrude(plate, 0.7, 0.015), extrude(collar, 1.9)])
}

function ring(): BufferGeometry {
  const outer = disc(1)
  outer.holes.push(circle(0.74))
  const inner = disc(0.56)
  inner.holes.push(circle(0.3))
  const cage = disc(0.75)
  cage.holes.push(circle(0.55))
  return combine([extrude(outer), extrude(inner), extrude(cage, 0.5, 0)])
}

function nut(): BufferGeometry {
  const body = polygon(6, 1)
  body.holes.push(circle(0.46))
  return extrude(body)
}

function bolt(): BufferGeometry {
  const head = extrude(polygon(6, 1), 0.28)
  head.translate(0.72, 0, 0)
  const shank = new CylinderGeometry(0.5, 0.42, 1.44, 14)
  shank.rotateZ(-Math.PI / 2)
  shank.translate(-0.28, 0, 0)
  return combine([head, shank])
}

function washer(): BufferGeometry {
  const body = disc(1)
  body.holes.push(circle(0.5))
  return extrude(body)
}

const BUILDERS: Record<PartShape, () => BufferGeometry> = {
  gear,
  flange,
  ring,
  nut,
  bolt,
  washer,
}

export interface PartGeometry {
  surface: BufferGeometry
  edges: BufferGeometry
}

export function createPartGeometry(shape: PartShape): PartGeometry {
  const surface = BUILDERS[shape]()
  return { surface, edges: new EdgesGeometry(surface, EDGE_ANGLE) }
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
