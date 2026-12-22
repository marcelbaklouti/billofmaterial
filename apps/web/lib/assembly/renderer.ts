import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three"

import { createHaloGeometry, createPartGeometry } from "./geometry"
import {
  PART_SHAPES,
  type Assembly,
  type AssemblyPart,
  type AssemblyShaft,
  type PartShape,
  type Point,
} from "./layout"
import {
  edgeFragmentShader,
  edgeVertexShader,
  haloFragmentShader,
  haloVertexShader,
  routeFragmentShader,
  routeVertexShader,
  shaftFragmentShader,
  shaftVertexShader,
  surfaceFragmentShader,
  surfaceVertexShader,
} from "./shaders"

export interface AssemblyColors {
  paper: string
  ink: string
  accent: string
  metalLight: string
  metalShade: string
  heat: [string, string, string, string]
  haloStrength: number
}

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export interface ScreenPoint {
  x: number
  y: number
}

export interface AssemblyCallbacks {
  onHover: (id: string | null, point: ScreenPoint | null) => void
  onSelect: (id: string | null) => void
  onFrame: () => void
}

interface PartState {
  part: AssemblyPart
  batch: Batch
  slot: number
  heat: number
  targetHeat: number
  reveal: number
  targetReveal: number
  focus: number
  targetFocus: number
}

interface Batch {
  condition: InstancedBufferAttribute
  states: PartState[]
}

interface ViewFrame {
  scale: number
  x: number
  y: number
}

interface PlaneBounds {
  minimumX: number
  maximumX: number
  minimumY: number
  maximumY: number
}

const STAGGER = 0.55
const DEFAULT_YAW = 0.72
const DEFAULT_PITCH = 0.5
const CAMERA_DISTANCE = 400
const MAXIMUM_SCALE = 118
const CLICK_TOLERANCE = 5
const SMALL_TARGET_RADIUS = 12
const HOT_THRESHOLD = 0.55
const SETTLED = 0.002

export class AssemblyRenderer {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
  private readonly uniforms = {
    uExplode: { value: 0 },
    uTime: { value: 0 },
    uFocusing: { value: 0 },
    uView: { value: new Vector3(0, 0, 1) },
    uPaper: { value: new Color() },
    uInk: { value: new Color() },
    uAccent: { value: new Color() },
    uMetalLight: { value: new Color() },
    uMetalShade: { value: new Color() },
    uHeat: { value: [new Color(), new Color(), new Color(), new Color()] },
    uHaloStrength: { value: 0.5 },
    uOpacity: { value: 0.55 },
  }
  private readonly surfaceMaterial: ShaderMaterial
  private readonly edgeMaterial: ShaderMaterial
  private readonly haloMaterial: ShaderMaterial
  private readonly shaftMaterial: ShaderMaterial
  private readonly routeMaterial: ShaderMaterial
  private readonly partGeometries = new Map(
    PART_SHAPES.map((shape) => [shape, createPartGeometry(shape)]),
  )
  private readonly haloGeometry = createHaloGeometry()
  private readonly routeMesh: Mesh<BufferGeometry, ShaderMaterial>
  private readonly resizeObserver: ResizeObserver
  private readonly visibilityObserver: IntersectionObserver
  private readonly listeners = new AbortController()

  private states = new Map<string, PartState>()
  private batches: Batch[] = []
  private shafts: AssemblyShaft[] = []
  private disposableGeometries: BufferGeometry[] = []
  private route: string[][] = []
  private selection: string | null = null
  private frame: ViewFrame | null = null
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  private width = 1
  private height = 1
  private yaw = DEFAULT_YAW
  private pitch = DEFAULT_PITCH
  private targetYaw = DEFAULT_YAW
  private targetPitch = DEFAULT_PITCH
  private zoom = 1
  private targetZoom = 1
  private explode = 0
  private targetExplode = 0
  private explodeSpeed = 1.6
  private animationHandle = 0
  private lastTime = 0
  private visible = true
  private hovered: string | null = null
  private disposed = false

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: AssemblyCallbacks,
    private readonly reducedMotion: boolean,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setClearColor(0x000000, 0)

    this.surfaceMaterial = this.createMaterial(
      surfaceVertexShader,
      surfaceFragmentShader,
    )
    this.surfaceMaterial.side = DoubleSide
    this.surfaceMaterial.polygonOffset = true
    this.surfaceMaterial.polygonOffsetFactor = 1.5
    this.surfaceMaterial.polygonOffsetUnits = 2
    this.edgeMaterial = this.createMaterial(
      edgeVertexShader,
      edgeFragmentShader,
    )
    this.edgeMaterial.transparent = true
    this.edgeMaterial.depthWrite = false
    this.haloMaterial = this.createMaterial(
      haloVertexShader,
      haloFragmentShader,
    )
    this.haloMaterial.transparent = true
    this.haloMaterial.depthWrite = false
    this.shaftMaterial = this.createMaterial(
      shaftVertexShader,
      shaftFragmentShader,
    )
    this.shaftMaterial.transparent = true
    this.shaftMaterial.depthWrite = false
    this.routeMaterial = this.createMaterial(
      routeVertexShader,
      routeFragmentShader,
    )
    this.routeMaterial.transparent = true
    this.routeMaterial.depthTest = false
    this.routeMaterial.side = DoubleSide

    this.routeMesh = new Mesh(new BufferGeometry(), this.routeMaterial)
    this.routeMesh.frustumCulled = false
    this.routeMesh.renderOrder = 10
    this.routeMesh.visible = false
    this.scene.add(this.routeMesh)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    this.visibilityObserver = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true
      if (this.visible) this.requestFrame()
    })
    this.visibilityObserver.observe(canvas)
    this.bindPointer()
    this.resize()
  }

  setColors(colors: AssemblyColors): void {
    this.uniforms.uPaper.value.set(colors.paper)
    this.uniforms.uInk.value.set(colors.ink)
    this.uniforms.uAccent.value.set(colors.accent)
    this.uniforms.uMetalLight.value.set(colors.metalLight)
    this.uniforms.uMetalShade.value.set(colors.metalShade)
    this.uniforms.uHeat.value.forEach((color, index) =>
      color.set(colors.heat[index]!),
    )
    this.uniforms.uHaloStrength.value = colors.haloStrength
    for (const color of [
      this.uniforms.uPaper.value,
      this.uniforms.uInk.value,
      this.uniforms.uAccent.value,
      this.uniforms.uMetalLight.value,
      this.uniforms.uMetalShade.value,
      ...this.uniforms.uHeat.value,
    ]) {
      color.convertLinearToSRGB()
    }
    this.requestFrame()
  }

  setAssembly(assembly: Assembly, revealed: boolean): void {
    const previous = this.states
    this.clearAssembly()
    this.states = new Map()
    this.shafts = assembly.shafts

    for (const shape of PART_SHAPES) {
      const parts = assembly.parts.filter((part) => part.shape === shape)
      if (parts.length > 0) this.addBatch(shape, parts, previous, revealed)
    }
    this.addShafts(assembly.shafts)
    this.selection = null
    this.route = []
    this.uniforms.uFocusing.value = 0
    this.routeMesh.visible = false
    this.hovered = null
    this.requestFrame()
  }

  setHeat(heatOf: (id: string) => number): void {
    for (const [id, state] of this.states) state.targetHeat = heatOf(id)
    this.requestFrame()
  }

  revealPart(id: string, heat: number): void {
    const state = this.states.get(id)
    if (!state) return
    state.targetReveal = 1
    state.targetHeat = heat
    this.requestFrame()
  }

  setExplode(
    value: number,
    options: { speed?: number; immediate?: boolean } = {},
  ): void {
    this.targetExplode = value
    this.explodeSpeed = options.speed ?? 6
    if (options.immediate || this.reducedMotion) {
      this.explode = value
    }
    this.requestFrame()
  }

  setInsets(insets: Insets): void {
    this.insets = insets
    this.requestFrame()
  }

  setFocus(
    selection: string | null,
    related: Set<string> | null,
    route: string[][],
  ): void {
    this.selection = selection
    this.route = route
    this.uniforms.uFocusing.value = selection ? 1 : 0
    for (const [id, state] of this.states) {
      state.targetFocus =
        related === null ? 0 : id === selection ? 1 : related.has(id) ? 0 : -1
    }
    this.routeMesh.visible = route.some((path) => path.length > 1)
    this.requestFrame()
  }

  changeZoom(factor: number): void {
    this.targetZoom = Math.min(6, Math.max(0.5, this.targetZoom * factor))
    this.requestFrame()
  }

  resetView(): void {
    this.targetYaw = DEFAULT_YAW
    this.targetPitch = DEFAULT_PITCH
    this.targetZoom = 1
    this.requestFrame()
  }

  project(id: string): ScreenPoint | null {
    const state = this.states.get(id)
    if (!state) return null
    return this.projectPoint(this.positionOf(state.part))
  }

  assemblyCentre(): ScreenPoint {
    const free = this.freeArea()
    return { x: free.x + free.width / 2, y: free.y + free.height / 2 }
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.animationHandle)
    this.listeners.abort()
    this.resizeObserver.disconnect()
    this.visibilityObserver.disconnect()
    this.clearAssembly()
    for (const { surface, edges } of this.partGeometries.values()) {
      surface.dispose()
      edges.dispose()
    }
    this.haloGeometry.dispose()
    this.routeMesh.geometry.dispose()
    for (const material of [
      this.surfaceMaterial,
      this.edgeMaterial,
      this.haloMaterial,
      this.shaftMaterial,
      this.routeMaterial,
    ]) {
      material.dispose()
    }
    this.renderer.dispose()
  }

  private createMaterial(
    vertexShader: string,
    fragmentShader: string,
  ): ShaderMaterial {
    return new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.uniforms,
      toneMapped: false,
    })
  }

  private addBatch(
    shape: PartShape,
    parts: AssemblyPart[],
    previous: Map<string, PartState>,
    revealed: boolean,
  ): void {
    const condition = new InstancedBufferAttribute(
      new Float32Array(parts.length * 4),
      4,
    )
    condition.setUsage(DynamicDrawUsage)
    const batch: Batch = { condition, states: [] }
    parts.forEach((part, slot) => {
      const known = previous.get(part.id)
      const state: PartState = {
        part,
        batch,
        slot,
        heat: known?.heat ?? 0,
        targetHeat: known?.targetHeat ?? 0,
        reveal: revealed ? (known?.reveal ?? 1) : 0,
        targetReveal: revealed ? 1 : 0,
        focus: 0,
        targetFocus: 0,
      }
      batch.states.push(state)
      this.states.set(part.id, state)
    })
    this.batches.push(batch)

    const vectors = (select: (part: AssemblyPart) => number[], size: number) =>
      new InstancedBufferAttribute(
        new Float32Array(parts.flatMap(select)),
        size,
      )
    const attributes = {
      assembledPosition: vectors((part) => part.assembled, 3),
      explodedPosition: vectors((part) => part.exploded, 3),
      partScale: vectors((part) => part.scale, 3),
      motion: vectors((part) => [part.angle, part.turns, part.delay, 0], 4),
      condition,
    }
    const { surface, edges } = this.partGeometries.get(shape)!
    const instanced = [surface, edges, this.haloGeometry].map((source) => {
      const geometry = new InstancedBufferGeometry()
      geometry.instanceCount = parts.length
      for (const [name, attribute] of Object.entries(source.attributes)) {
        geometry.setAttribute(name, attribute)
      }
      if (source.index) geometry.setIndex(source.index)
      for (const [name, attribute] of Object.entries(attributes)) {
        geometry.setAttribute(name, attribute)
      }
      this.disposableGeometries.push(geometry)
      return geometry
    })
    const objects = [
      new Mesh(instanced[0], this.surfaceMaterial),
      new LineSegments(instanced[1], this.edgeMaterial),
      new Mesh(instanced[2], this.haloMaterial),
    ]
    objects.forEach((object, order) => {
      object.frustumCulled = false
      object.renderOrder = [0, 2, 1][order]!
      object.userData.assembly = true
      this.scene.add(object)
    })
    this.writeConditions(batch)
  }

  private addShafts(shafts: AssemblyShaft[]): void {
    const assembled: number[] = []
    const exploded: number[] = []
    const interpolate = (from: Point, to: Point, fraction: number) =>
      from.map((value, axis) => value + (to[axis]! - value) * fraction)
    for (const shaft of shafts) {
      const length = shaft.explodedEnd[0] - shaft.explodedStart[0]
      const pattern = 1.1
      const count = Math.max(1, Math.round(length / pattern))
      for (let index = 0; index < count; index += 1) {
        for (const [start, end] of [
          [0, 0.68],
          [0.8, 0.88],
        ] as const) {
          for (const fraction of [
            (index + start) / count,
            (index + end) / count,
          ]) {
            assembled.push(
              ...interpolate(
                shaft.assembledStart,
                shaft.assembledEnd,
                fraction,
              ),
            )
            exploded.push(
              ...interpolate(shaft.explodedStart, shaft.explodedEnd, fraction),
            )
          }
        }
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(assembled), 3),
    )
    geometry.setAttribute(
      "explodedPosition",
      new BufferAttribute(new Float32Array(exploded), 3),
    )
    this.disposableGeometries.push(geometry)
    const lines = new LineSegments(geometry, this.shaftMaterial)
    lines.frustumCulled = false
    lines.userData.assembly = true
    this.scene.add(lines)
  }

  private clearAssembly(): void {
    for (const object of [...this.scene.children]) {
      if (object.userData.assembly) this.scene.remove(object)
    }
    for (const geometry of this.disposableGeometries) geometry.dispose()
    this.disposableGeometries = []
    this.batches = []
    this.shafts = []
  }

  private requestFrame(): void {
    if (this.animationHandle || this.disposed) return
    this.lastTime = performance.now()
    this.animationHandle = requestAnimationFrame(this.renderFrame)
  }

  private readonly renderFrame = (time: number): void => {
    this.animationHandle = 0
    if (this.disposed) return
    const delta = Math.min((time - this.lastTime) / 1000, 0.05)
    this.lastTime = time
    const moving = this.advance(delta)
    this.updateCamera(delta)
    this.updateRoute()
    this.renderer.render(this.scene, this.camera)
    this.callbacks.onFrame()
    if (this.visible && (moving || this.isAlive())) {
      this.animationHandle = requestAnimationFrame(this.renderFrame)
    }
  }

  private isAlive(): boolean {
    if (this.reducedMotion || document.hidden) return false
    if (this.routeMesh.visible) return true
    for (const state of this.states.values()) {
      if (state.heat > HOT_THRESHOLD) return true
    }
    return false
  }

  private advance(delta: number): boolean {
    let moving = false
    const follow = (current: number, target: number, speed: number): number => {
      const difference = target - current
      if (Math.abs(difference) < SETTLED) return target
      moving = true
      if (this.reducedMotion) return target
      return current + difference * (1 - Math.exp(-speed * delta))
    }

    if (!this.reducedMotion) this.uniforms.uTime.value += delta
    this.explode = follow(this.explode, this.targetExplode, this.explodeSpeed)
    this.uniforms.uExplode.value = this.explode
    this.yaw = follow(this.yaw, this.targetYaw, 12)
    this.pitch = follow(this.pitch, this.targetPitch, 12)
    this.zoom = follow(this.zoom, this.targetZoom, 10)

    for (const batch of this.batches) {
      let changed = false
      for (const state of batch.states) {
        const { heat, reveal, focus } = state
        state.heat = follow(heat, state.reveal > 0.5 ? state.targetHeat : 0, 4)
        state.focus = follow(focus, state.targetFocus, 10)
        if (reveal !== state.targetReveal) {
          moving = true
          state.reveal = this.reducedMotion
            ? state.targetReveal
            : Math.min(state.targetReveal, reveal + delta * 1.7)
        }
        changed ||=
          heat !== state.heat ||
          reveal !== state.reveal ||
          focus !== state.focus
      }
      if (changed) this.writeConditions(batch)
    }
    return moving
  }

  private writeConditions(batch: Batch): void {
    for (const state of batch.states) {
      batch.condition.setXYZW(
        state.slot,
        state.heat,
        state.reveal,
        state.focus,
        0,
      )
    }
    batch.condition.needsUpdate = true
  }

  private progressOf(part: AssemblyPart): number {
    const raw = Math.min(
      1,
      Math.max(0, this.explode * (1 + STAGGER) - part.delay * STAGGER),
    )
    return raw * raw * (3 - 2 * raw)
  }

  private positionOf(part: AssemblyPart): Point {
    const progress = this.progressOf(part)
    return part.assembled.map(
      (value, axis) => value + (part.exploded[axis]! - value) * progress,
    ) as Point
  }

  private viewAxes(): { right: Vector3; up: Vector3; view: Vector3 } {
    const view = new Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    )
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
    const up = new Vector3().crossVectors(view, right)
    return { right, up, view }
  }

  private freeArea(): { x: number; y: number; width: number; height: number } {
    const { top, right, bottom, left } = this.insets
    return {
      x: left,
      y: top,
      width: Math.max(80, this.width - left - right),
      height: Math.max(80, this.height - top - bottom),
    }
  }

  private planeBounds(right: Vector3, up: Vector3): PlaneBounds | null {
    const bounds: PlaneBounds = {
      minimumX: Number.POSITIVE_INFINITY,
      maximumX: Number.NEGATIVE_INFINITY,
      minimumY: Number.POSITIVE_INFINITY,
      maximumY: Number.NEGATIVE_INFINITY,
    }
    const include = ([x, y, z]: Point, radius: number) => {
      const planeX = x * right.x + y * right.y + z * right.z
      const planeY = x * up.x + y * up.y + z * up.z
      bounds.minimumX = Math.min(bounds.minimumX, planeX - radius)
      bounds.maximumX = Math.max(bounds.maximumX, planeX + radius)
      bounds.minimumY = Math.min(bounds.minimumY, planeY - radius)
      bounds.maximumY = Math.max(bounds.maximumY, planeY + radius)
    }
    if (this.selection) {
      const focused = new Set([this.selection, ...this.route.flat()])
      for (const id of focused) {
        const state = this.states.get(id)
        if (state) include(this.positionOf(state.part), state.part.radius + 1.6)
      }
    } else {
      for (const { part } of this.states.values()) {
        include(this.positionOf(part), part.radius)
      }
      for (const shaft of this.shafts) {
        const progress = this.explode
        for (const [from, to] of [
          [shaft.assembledStart, shaft.explodedStart],
          [shaft.assembledEnd, shaft.explodedEnd],
        ] as const) {
          include(
            from.map(
              (value, axis) => value + (to[axis]! - value) * progress,
            ) as Point,
            0,
          )
        }
      }
    }
    return Number.isFinite(bounds.minimumX) ? bounds : null
  }

  private updateCamera(delta: number): void {
    const { right, up, view } = this.viewAxes()
    const bounds = this.planeBounds(right, up)
    if (!bounds) return
    const free = this.freeArea()
    const scale = Math.min(
      free.width / (bounds.maximumX - bounds.minimumX),
      free.height / (bounds.maximumY - bounds.minimumY),
      MAXIMUM_SCALE,
    )
    const target: ViewFrame = {
      scale,
      x: (bounds.minimumX + bounds.maximumX) / 2,
      y: (bounds.minimumY + bounds.maximumY) / 2,
    }
    if (!this.frame || this.reducedMotion) this.frame = target
    else {
      const blend = 1 - Math.exp(-7 * delta)
      this.frame = {
        scale: this.frame.scale + (target.scale - this.frame.scale) * blend,
        x: this.frame.x + (target.x - this.frame.x) * blend,
        y: this.frame.y + (target.y - this.frame.y) * blend,
      }
      if (
        Math.abs(this.frame.scale - target.scale) > 0.02 ||
        Math.abs(this.frame.x - target.x) > SETTLED ||
        Math.abs(this.frame.y - target.y) > SETTLED
      ) {
        queueMicrotask(() => this.requestFrame())
      }
    }

    const pixelsPerUnit = this.frame.scale * this.zoom
    const offsetX = (free.x + free.width / 2 - this.width / 2) / pixelsPerUnit
    const offsetY =
      (this.height / 2 - (free.y + free.height / 2)) / pixelsPerUnit
    const planeX = this.frame.x - offsetX
    const planeY = this.frame.y - offsetY
    this.camera.left = -this.width / 2 / pixelsPerUnit
    this.camera.right = -this.camera.left
    this.camera.top = this.height / 2 / pixelsPerUnit
    this.camera.bottom = -this.camera.top
    const centre = right.multiplyScalar(planeX).add(up.multiplyScalar(planeY))
    this.camera.position.copy(centre).addScaledVector(view, CAMERA_DISTANCE)
    this.camera.up.set(0, 1, 0)
    this.camera.lookAt(centre)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
    this.uniforms.uView.value.copy(view)
  }

  private updateRoute(): void {
    if (!this.routeMesh.visible) return
    const { view } = this.viewAxes()
    const pixelsPerUnit = this.width / (this.camera.right - this.camera.left)
    const halfWidth = 1.6 / pixelsPerUnit
    const positions: number[] = []
    const along: number[] = []
    for (const path of this.route) {
      const points = path.flatMap((id) => {
        const state = this.states.get(id)
        return state ? [new Vector3(...this.positionOf(state.part))] : []
      })
      let travelled = 0
      for (let index = 1; index < points.length; index += 1) {
        const from = points[index - 1]!
        const to = points[index]!
        const direction = new Vector3().subVectors(to, from)
        const length = direction.length()
        const side = direction
          .clone()
          .cross(view)
          .normalize()
          .multiplyScalar(halfWidth)
        const corners = [
          from.clone().add(side),
          from.clone().sub(side),
          to.clone().add(side),
          to.clone().sub(side),
        ] as const
        const distances = [
          travelled,
          travelled,
          travelled + length,
          travelled + length,
        ]
        for (const corner of [0, 1, 2, 2, 1, 3]) {
          positions.push(...corners[corner]!.toArray())
          along.push(distances[corner]!)
        }
        travelled += length
      }
    }
    this.routeMesh.geometry.dispose()
    const geometry = new BufferGeometry()
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(positions), 3),
    )
    geometry.setAttribute(
      "along",
      new BufferAttribute(new Float32Array(along), 1),
    )
    this.routeMesh.geometry = geometry
  }

  private projectPoint(point: Point): ScreenPoint {
    const projected = new Vector3(...point).project(this.camera)
    return {
      x: ((projected.x + 1) / 2) * this.width,
      y: ((1 - projected.y) / 2) * this.height,
    }
  }

  private pick(clientX: number, clientY: number): string | null {
    const area = this.canvas.getBoundingClientRect()
    const x = clientX - area.left
    const y = clientY - area.top
    const pixelsPerUnit = this.width / (this.camera.right - this.camera.left)
    const { view } = this.viewAxes()
    let best: string | null = null
    let bestDepth = Number.NEGATIVE_INFINITY
    for (const [id, state] of this.states) {
      if (state.targetFocus < 0 && this.selection) continue
      const position = this.positionOf(state.part)
      const point = this.projectPoint(position)
      const distance = Math.hypot(point.x - x, point.y - y)
      const reach = Math.max(
        state.part.radius * pixelsPerUnit * 0.82,
        Math.min(SMALL_TARGET_RADIUS, state.part.radius * pixelsPerUnit * 1.6),
      )
      if (distance > reach) continue
      const depth =
        position[0] * view.x + position[1] * view.y + position[2] * view.z
      const isFastener =
        state.part.shape === "bolt" || state.part.shape === "washer"
      const priority = depth + (isFastener ? 2.5 : 0)
      if (priority > bestDepth) {
        bestDepth = priority
        best = id
      }
    }
    return best
  }

  private bindPointer(): void {
    const { signal } = this.listeners
    const pointers = new Map<number, ScreenPoint>()
    let travelled = 0
    let pinchDistance = 0

    this.canvas.addEventListener(
      "pointerdown",
      (event) => {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
        travelled = 0
        pinchDistance = 0
        this.canvas.setPointerCapture(event.pointerId)
      },
      { signal },
    )
    this.canvas.addEventListener(
      "pointermove",
      (event) => {
        const previous = pointers.get(event.pointerId)
        if (!previous) {
          if (event.pointerType === "mouse")
            this.hover(event.clientX, event.clientY)
          return
        }
        const deltaX = event.clientX - previous.x
        const deltaY = event.clientY - previous.y
        travelled += Math.abs(deltaX) + Math.abs(deltaY)
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pointers.size === 2) {
          const [first, second] = [...pointers.values()] as [
            ScreenPoint,
            ScreenPoint,
          ]
          const distance = Math.hypot(first.x - second.x, first.y - second.y)
          if (pinchDistance > 0) this.changeZoom(distance / pinchDistance)
          pinchDistance = distance
          return
        }
        if (travelled > CLICK_TOLERANCE) {
          this.targetYaw -= deltaX * 0.006
          this.targetPitch = Math.min(
            1.35,
            Math.max(-0.4, this.targetPitch + deltaY * 0.005),
          )
          this.setHovered(null, null)
          this.requestFrame()
        }
      },
      { signal },
    )
    const release = (event: PointerEvent) => {
      const wasPressed = pointers.delete(event.pointerId)
      if (
        event.type === "pointerup" &&
        wasPressed &&
        travelled <= CLICK_TOLERANCE &&
        pointers.size === 0
      ) {
        this.callbacks.onSelect(this.pick(event.clientX, event.clientY))
      }
    }
    this.canvas.addEventListener("pointerup", release, { signal })
    this.canvas.addEventListener("pointercancel", release, { signal })
    this.canvas.addEventListener(
      "pointerleave",
      () => this.setHovered(null, null),
      {
        signal,
      },
    )
    this.canvas.addEventListener(
      "wheel",
      (event) => {
        if (!event.ctrlKey && !event.metaKey) return
        event.preventDefault()
        this.changeZoom(Math.exp(-event.deltaY * 0.004))
      },
      { signal, passive: false },
    )
    document.addEventListener(
      "visibilitychange",
      () => {
        if (!document.hidden) this.requestFrame()
      },
      { signal },
    )
  }

  private hover(clientX: number, clientY: number): void {
    const area = this.canvas.getBoundingClientRect()
    const id = this.pick(clientX, clientY)
    this.setHovered(
      id,
      id ? { x: clientX - area.left, y: clientY - area.top } : null,
    )
  }

  private setHovered(id: string | null, point: ScreenPoint | null): void {
    if (id === null && this.hovered === null) return
    this.hovered = id
    this.canvas.style.cursor = id ? "pointer" : ""
    this.callbacks.onHover(id, point)
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.canvas
    if (clientWidth === 0 || clientHeight === 0) return
    this.width = clientWidth
    this.height = clientHeight
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.frame = null
    this.requestFrame()
  }
}
