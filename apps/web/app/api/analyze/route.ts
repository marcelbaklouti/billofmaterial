import {
  analyzeProject,
  ProjectError,
  type AnalysisEvent,
} from "@billofmaterial/sbom-core"

import {
  projectGraphSchema,
  type AnalyzedPart,
  type StreamMessage,
} from "@/lib/analysis-protocol"
import { nodesFromGraph } from "@/lib/assembly/layout"

export const maxDuration = 300

const MAXIMUM_BODY_LENGTH = 4_400_000
const FLUSH_INTERVAL = 60

export async function POST(request: Request): Promise<Response> {
  const body = await request.text()
  if (body.length > MAXIMUM_BODY_LENGTH) {
    return Response.json(
      {
        message:
          "This project is too large to analyse in the browser. Use the command line tool instead.",
      },
      { status: 413 },
    )
  }
  const parsed = projectGraphSchema.safeParse(parseJson(body))
  if (!parsed.success) {
    return Response.json(
      {
        message:
          "The project could not be read. Reload the page and try again.",
      },
      { status: 400 },
    )
  }

  const cancellation = new AbortController()
  const signal = AbortSignal.any([request.signal, cancellation.signal])
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (message: StreamMessage) => {
        if (!signal.aborted) {
          controller.enqueue(encoder.encode(`${JSON.stringify(message)}\n`))
        }
      }
      let pendingParts: AnalyzedPart[] = []
      let progress = { completed: 0, total: 0 }
      let lastFlush = 0
      const flush = () => {
        if (pendingParts.length === 0) return
        send({ type: "parts", parts: pendingParts, ...progress })
        pendingParts = []
        lastFlush = Date.now()
      }
      const forward = (event: AnalysisEvent) => {
        if (event.type === "component") {
          pendingParts.push({ id: event.id, level: event.level })
          progress = { completed: event.completed, total: event.total }
          if (Date.now() - lastFlush >= FLUSH_INTERVAL) flush()
          return
        }
        flush()
        if (event.type === "graph") {
          const nodes = nodesFromGraph(event.graph)
          const position = new Map(nodes.map((node, index) => [node.id, index]))
          send({
            type: "graph",
            nodes: nodes.map((node) => ({
              ...node,
              dependencies: node.dependencies.flatMap(
                (id) => position.get(id) ?? [],
              ),
            })),
          })
        } else if (event.type === "stage") {
          send({ type: "stage", stage: event.stage })
        } else if (event.type === "resolving") {
          send({ type: "resolving", resolved: event.resolved })
        } else {
          send({ type: "complete", report: event.report })
        }
      }

      try {
        await analyzeProject(parsed.data, { signal, onEvent: forward })
      } catch (error) {
        if (!signal.aborted) {
          if (!(error instanceof ProjectError)) console.error(error)
          send({
            type: "error",
            message:
              error instanceof ProjectError
                ? error.message
                : "The analysis stopped unexpectedly. Try again in a moment.",
          })
        }
      }
      if (!signal.aborted) controller.close()
    },
    cancel() {
      cancellation.abort()
    },
  })

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  })
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}
