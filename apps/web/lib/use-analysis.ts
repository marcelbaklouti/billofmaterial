"use client"

import {
  parseProject,
  ProjectError,
  type AnalysisStage,
  type ProjectGraph,
  type SBOMReport,
  type SourceFile,
} from "@billofmaterial/sbom-core"
import { useCallback, useRef, useState } from "react"

import type { AnalyzedPart, StreamMessage } from "./analysis-protocol"
import { nodesFromGraph, type AssemblyNode } from "./assembly/layout"
import { IntakeError } from "./intake"

export interface AnalysisProgress {
  projectName: string
  resolves: boolean
  stage: AnalysisStage | "reading"
  resolved: number
  completed: number
  total: number
  hot: AnalyzedPart[]
}

export type AnalysisState =
  | { phase: "idle"; error: string | null }
  | { phase: "review"; graph: ProjectGraph; privateCount: number }
  | {
      phase: "running"
      progress: AnalysisProgress
      nodes: AssemblyNode[] | null
    }
  | { phase: "report"; report: SBOMReport; isExample: boolean }

export type SourceLoader = (signal: AbortSignal) => Promise<SourceFile[]>

const HOT_LIST_LENGTH = 6

export function useAnalysis(onParts: (parts: AnalyzedPart[]) => void) {
  const [state, setState] = useState<AnalysisState>({
    phase: "idle",
    error: null,
  })
  const controller = useRef<AbortController | null>(null)

  const run = useCallback(
    async (graph: ProjectGraph, signal: AbortSignal) => {
      const update = (change: Partial<AnalysisProgress>) =>
        setState((current) =>
          current.phase === "running"
            ? { ...current, progress: { ...current.progress, ...change } }
            : current,
        )
      setState({
        phase: "running",
        nodes: graph.packages.length > 0 ? nodesFromGraph(graph) : null,
        progress: {
          projectName: graph.name,
          resolves: graph.resolution === "pending",
          stage: "reading",
          resolved: 0,
          completed: 0,
          total: graph.packages.length,
          hot: [],
        },
      })

      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(graph),
        signal,
      })
      if (!response.ok || !response.body) {
        const details = (await response.json().catch(() => null)) as {
          message?: string
        } | null
        throw new IntakeError(
          details?.message ??
            "The analysis service did not answer. Try again in a moment.",
        )
      }

      let finished = false
      for await (const message of readMessages(response.body)) {
        signal.throwIfAborted()
        switch (message.type) {
          case "stage":
            update({ stage: message.stage })
            break
          case "resolving":
            update({ resolved: message.resolved })
            break
          case "graph": {
            const nodes = message.nodes.map((node) => ({
              ...node,
              dependencies: node.dependencies.map(
                (index) => message.nodes[index]!.id,
              ),
            }))
            setState((current) =>
              current.phase === "running"
                ? {
                    ...current,
                    nodes: current.nodes ?? nodes,
                    progress: { ...current.progress, total: nodes.length },
                  }
                : current,
            )
            break
          }
          case "parts": {
            onParts(message.parts)
            const hot = message.parts.filter(
              (part) => part.level === "critical" || part.level === "high",
            )
            setState((current) =>
              current.phase === "running"
                ? {
                    ...current,
                    progress: {
                      ...current.progress,
                      completed: message.completed,
                      total: message.total,
                      hot: [...hot.reverse(), ...current.progress.hot].slice(
                        0,
                        HOT_LIST_LENGTH,
                      ),
                    },
                  }
                : current,
            )
            break
          }
          case "complete":
            finished = true
            setState({
              phase: "report",
              report: message.report,
              isExample: false,
            })
            break
          case "error":
            throw new IntakeError(message.message)
        }
      }
      if (!finished) {
        throw new IntakeError(
          "The connection closed before the analysis finished. Try again.",
        )
      }
    },
    [onParts],
  )

  const guard = useCallback(
    async (work: (signal: AbortSignal) => Promise<void>): Promise<boolean> => {
      controller.current?.abort()
      const current = new AbortController()
      controller.current = current
      try {
        await work(current.signal)
        return !current.signal.aborted
      } catch (error) {
        if (current.signal.aborted) return false
        const isExpected =
          error instanceof IntakeError || error instanceof ProjectError
        if (!isExpected) console.error(error)
        setState({
          phase: "idle",
          error: isExpected
            ? error.message
            : "Something went wrong while reading the project. Check your connection and try again.",
        })
        return false
      }
    },
    [],
  )

  const start = useCallback(
    (load: SourceLoader, label: string) =>
      guard(async (signal) => {
        setState({
          phase: "running",
          nodes: null,
          progress: {
            projectName: label,
            resolves: false,
            stage: "reading",
            resolved: 0,
            completed: 0,
            total: 0,
            hot: [],
          },
        })
        const graph = parseProject(await load(signal))
        const privateCount = graph.packages.filter(
          (entry) => entry.origin === "private-registry",
        ).length
        if (privateCount > 0) {
          setState({ phase: "review", graph, privateCount })
          return
        }
        await run(graph, signal)
      }),
    [guard, run],
  )

  const continueReview = useCallback(
    (includePrivate: boolean) => {
      if (state.phase !== "review") return
      const { graph } = state
      void guard((signal) =>
        run(
          includePrivate
            ? {
                ...graph,
                packages: graph.packages.map((entry) =>
                  entry.origin === "private-registry"
                    ? { ...entry, origin: "npm" as const }
                    : entry,
                ),
              }
            : graph,
          signal,
        ),
      )
    },
    [guard, run, state],
  )

  const showExample = useCallback((report: SBOMReport) => {
    controller.current?.abort()
    setState({ phase: "report", report, isExample: true })
  }, [])

  const reset = useCallback(() => {
    controller.current?.abort()
    setState({ phase: "idle", error: null })
  }, [])

  return { state, start, continueReview, showExample, reset }
}

async function* readMessages(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<StreamMessage> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        if (line) yield JSON.parse(line) as StreamMessage
      }
    }
    if (buffer.trim()) yield JSON.parse(buffer) as StreamMessage
  } finally {
    void reader.cancel().catch(() => undefined)
  }
}
