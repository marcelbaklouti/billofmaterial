"use client"

import { cn } from "@workspace/ui/lib/utils"
import { useTheme } from "next-themes"
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react"

import { buildAssembly, type AssemblyNode } from "@/lib/assembly/layout"
import type {
  AssemblyColors,
  AssemblyRenderer,
  Insets,
  ScreenPoint,
} from "@/lib/assembly/renderer"

export interface Balloon {
  id: string
  itemNumber: number
  name: string
}

export interface AssemblyHandle {
  revealPart: (id: string, heat: number) => void
  changeZoom: (factor: number) => void
  resetView: () => void
}

export interface AssemblyFocus {
  selection: string | null
  related: Set<string>
  route: string[][]
}

interface AssemblyViewProps {
  handle: Ref<AssemblyHandle>
  nodes: AssemblyNode[] | null
  revealed: boolean
  heat: Map<string, number> | null
  explode: number
  explodeSpeed?: number
  spinning: boolean
  insets: Insets
  focus: AssemblyFocus | null
  balloons: Balloon[]
  label: string
  onSelect: (id: string | null) => void
  describe: (id: string) => string | null
  className?: string
}

const BALLOON_DISTANCE = 58
const BALLOON_GAP = 46

function readColors(element: HTMLElement): AssemblyColors {
  const style = getComputedStyle(element)
  const read = (name: string) => style.getPropertyValue(`--${name}`).trim()
  return {
    paper: read("film"),
    ink: read("ink"),
    accent: read("accent"),
    metalLight: read("metal-light"),
    metalShade: read("metal-shade"),
    heat: [
      read("heat-low"),
      read("heat-medium"),
      read("heat-high"),
      read("heat-critical"),
    ],
    haloStrength: Number(read("halo-strength")),
    edgeStrength: Number(read("edge-strength")),
  }
}

export function AssemblyView({
  handle,
  nodes,
  revealed,
  heat,
  explode,
  explodeSpeed,
  spinning,
  insets,
  focus,
  balloons,
  label,
  onSelect,
  describe,
  className,
}: AssemblyViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const balloonLayerRef = useRef<HTMLDivElement>(null)
  const [renderer, setRenderer] = useState<AssemblyRenderer | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [hovered, setHovered] = useState<{
    id: string
    point: ScreenPoint
  } | null>(null)
  const { resolvedTheme } = useTheme()
  const selectRef = useRef(onSelect)
  const assembly = useMemo(() => (nodes ? buildAssembly(nodes) : null), [nodes])

  useEffect(() => {
    selectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let instance: AssemblyRenderer | null = null
    let cancelled = false
    void import("@/lib/assembly/renderer")
      .then((module) => {
        if (cancelled) return
        instance = new module.AssemblyRenderer(
          canvas,
          {
            onHover: (id, point) =>
              setHovered(id && point ? { id, point } : null),
            onSelect: (id) => selectRef.current(id),
            onFrame: () => {
              if (instance && balloonLayerRef.current) {
                placeBalloons(instance, balloonLayerRef.current)
                placeLabels(instance, balloonLayerRef.current)
              }
            },
          },
          window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        )
        setRenderer(instance)
      })
      .catch(() => setUnsupported(true))
    return () => {
      cancelled = true
      instance?.dispose()
      setRenderer(null)
    }
  }, [])

  useEffect(() => {
    if (!renderer || !canvasRef.current) return
    const canvas = canvasRef.current
    const frame = requestAnimationFrame(() =>
      renderer.setColors(readColors(canvas)),
    )
    return () => cancelAnimationFrame(frame)
  }, [renderer, resolvedTheme])

  useEffect(() => {
    if (renderer)
      renderer.setAssembly(
        assembly ?? { parts: [], shafts: [], labels: [] },
        revealed,
      )
  }, [renderer, assembly, revealed])

  useEffect(() => {
    if (renderer && heat) renderer.setHeat((id) => heat.get(id) ?? 0)
  }, [renderer, heat, assembly])

  useEffect(() => {
    renderer?.setExplode(explode, { speed: explodeSpeed })
  }, [renderer, explode, explodeSpeed])

  useEffect(() => {
    renderer?.setSpinning(spinning)
  }, [renderer, spinning])

  useEffect(() => {
    renderer?.setInsets(insets)
  }, [renderer, insets])

  useEffect(() => {
    renderer?.setFocus(
      focus?.selection ?? null,
      focus?.related ?? null,
      focus?.route ?? [],
    )
  }, [renderer, focus, assembly, revealed])

  useImperativeHandle(
    handle,
    () => ({
      revealPart: (id, value) => renderer?.revealPart(id, value),
      changeZoom: (factor) => renderer?.changeZoom(factor),
      resetView: () => renderer?.resetView(),
    }),
    [renderer],
  )

  return (
    <div className={cn("absolute inset-0 overflow-hidden", className)}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={label}
        className={cn(
          "absolute inset-0 size-full touch-pan-y transition-opacity duration-700",
          renderer && assembly ? "opacity-100" : "opacity-0",
        )}
      />
      {unsupported && (
        <p className="absolute right-6 bottom-6 max-w-xs text-sm text-graphite">
          The 3D view needs WebGL, which this browser does not offer. Everything
          else works without it.
        </p>
      )}
      <div
        ref={balloonLayerRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
      >
        <svg className="absolute inset-0 size-full">
          {balloons.map((balloon) => (
            <g
              key={balloon.id}
              data-leader={balloon.id}
              className="text-ink"
              opacity={0}
            >
              <line stroke="currentColor" strokeWidth={1} />
              <circle r={2.5} fill="currentColor" />
            </g>
          ))}
        </svg>
        {assembly?.labels.map((entry) => (
          <p
            key={entry.text}
            data-shaft-label
            className="absolute top-0 left-0 rounded-[2px] bg-film/85 px-1.5 text-sm text-graphite opacity-0 max-md:hidden"
          >
            {entry.text}
          </p>
        ))}
        {balloons.map((balloon) => (
          <div
            key={balloon.id}
            data-balloon={balloon.id}
            className="absolute top-0 left-0 flex items-center gap-1.5 opacity-0"
          >
            <span className="grid h-8 min-w-8 shrink-0 place-items-center rounded-full border border-ink bg-sheet px-1.5 font-display text-base leading-none font-semibold">
              {balloon.itemNumber}
            </span>
            <span className="hidden rounded-[2px] bg-film/85 px-1 text-sm font-medium md:inline">
              {balloon.name}
            </span>
          </div>
        ))}
      </div>
      {hovered && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 rounded-[3px] bg-ink px-2.5 py-1.5 text-sm whitespace-nowrap text-film"
          style={{
            left: hovered.point.x,
            top: hovered.point.y,
            transform: "translate(12px, calc(-100% - 8px))",
          }}
        >
          <p className="font-medium">{hovered.id}</p>
          <p>{describe(hovered.id)}</p>
        </div>
      )}
    </div>
  )
}

function placeLabels(renderer: AssemblyRenderer, layer: HTMLDivElement): void {
  const points = renderer.projectLabels()
  layer
    .querySelectorAll<HTMLElement>("[data-shaft-label]")
    .forEach((element, index) => {
      const point = points[index]
      if (!point) return
      element.style.opacity = "1"
      element.style.transform = `translate(${point.x.toFixed(1)}px, ${(point.y - 14).toFixed(1)}px) translate(-50%, -100%)`
    })
}

interface PlacedBalloon {
  id: string
  anchor: ScreenPoint
  x: number
  y: number
}

function placeBalloons(
  renderer: AssemblyRenderer,
  layer: HTMLDivElement,
): void {
  const elements = [...layer.querySelectorAll<HTMLElement>("[data-balloon]")]
  if (elements.length === 0) return
  const centre = renderer.assemblyCentre()
  const { clientWidth: width, clientHeight: height } = layer
  const placed: PlacedBalloon[] = elements.flatMap((element) => {
    const id = element.dataset.balloon!
    const anchor = renderer.project(id)
    if (!anchor) return []
    const deltaX = anchor.x - centre.x
    const deltaY = anchor.y - centre.y
    const length = Math.hypot(deltaX, deltaY) || 1
    return [
      {
        id,
        anchor,
        x: anchor.x + (deltaX / length) * BALLOON_DISTANCE,
        y: anchor.y + (deltaY / length) * BALLOON_DISTANCE - 34,
      },
    ]
  })

  for (let round = 0; round < 12; round += 1) {
    for (let first = 0; first < placed.length; first += 1) {
      for (let second = first + 1; second < placed.length; second += 1) {
        const left = placed[first]!
        const right = placed[second]!
        const gapY = right.y - left.y
        if (Math.abs(right.x - left.x) > 170 || Math.abs(gapY) >= BALLOON_GAP)
          continue
        const push = (BALLOON_GAP - Math.abs(gapY)) / 2
        const direction = gapY >= 0 ? 1 : -1
        left.y -= push * direction
        right.y += push * direction
      }
    }
  }

  const positions = new Map(placed.map((entry) => [entry.id, entry]))
  for (const element of elements) {
    const entry = positions.get(element.dataset.balloon!)
    if (!entry) {
      element.style.opacity = "0"
      continue
    }
    const x = Math.min(width - 24, Math.max(24, entry.x))
    const y = Math.min(height - 24, Math.max(24, entry.y))
    element.style.opacity = "1"
    element.style.transform = `translate(${(x - 16).toFixed(1)}px, ${(y - 16).toFixed(1)}px)`
    entry.x = x
    entry.y = y
  }
  for (const group of layer.querySelectorAll<SVGGElement>("[data-leader]")) {
    const entry = positions.get(group.dataset.leader!)
    if (!entry) {
      group.setAttribute("opacity", "0")
      continue
    }
    const line = group.firstElementChild!
    const dot = group.lastElementChild!
    const length =
      Math.hypot(entry.anchor.x - entry.x, entry.anchor.y - entry.y) || 1
    const inset = 16 / length
    line.setAttribute(
      "x1",
      String(entry.x + (entry.anchor.x - entry.x) * inset),
    )
    line.setAttribute(
      "y1",
      String(entry.y + (entry.anchor.y - entry.y) * inset),
    )
    line.setAttribute("x2", String(entry.anchor.x))
    line.setAttribute("y2", String(entry.anchor.y))
    dot.setAttribute("cx", String(entry.anchor.x))
    dot.setAttribute("cy", String(entry.anchor.y))
    group.setAttribute("opacity", "0.75")
  }
}
