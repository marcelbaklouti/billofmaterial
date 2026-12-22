"use client"

import {
  introductionPaths,
  type Component,
  type SBOMReport,
} from "@billofmaterial/sbom-core"
import { Button } from "@workspace/ui/components/button"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { cn } from "@workspace/ui/lib/utils"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import type { AnalyzedPart } from "@/lib/analysis-protocol"
import { nodesFromComponents } from "@/lib/assembly/layout"
import type { Insets } from "@/lib/assembly/renderer"
import { formatCount } from "@/lib/format"
import {
  describeRepository,
  fetchRepository,
  parseRepository,
} from "@/lib/github"
import {
  heatValue,
  LENSES,
  riskStep,
  type HeatStep,
  type LensName,
} from "@/lib/lenses"
import { useAnalysis, type SourceLoader } from "@/lib/use-analysis"

import {
  AssemblyView,
  type AssemblyFocus,
  type AssemblyHandle,
  type Balloon,
} from "./assembly/assembly-view"
import { IntakePanel } from "./intake-panel"
import { ProgressPanel } from "./progress-panel"
import { EvidencePanel } from "./report/evidence-panel"
import { ExportPanel } from "./report/export-panel"
import { FixList } from "./report/fix-list"
import { FixSummary } from "./report/fix-summary"
import { LicenseOverview } from "./report/license-overview"
import { PartInspector } from "./report/part-inspector"
import { PartsList } from "./report/parts-list"
import { TitleBlock } from "./report/title-block"
import { ShapeLegend } from "./shape-legend"
import { SiteHeader } from "./site-header"
import { StageControls } from "./stage-controls"

const NO_BALLOONS: Balloon[] = []
const BALLOON_LIMIT = 6
const PATH_LIMIT = 4
const WIDE_LAYOUT = "(min-width: 64rem)"

const LANDING_INSETS: Insets = { top: 40, right: 30, bottom: 40, left: 550 }
const RUNNING_INSETS: Insets = { top: 60, right: 40, bottom: 60, left: 520 }
const REPORT_INSETS: Insets = { top: 120, right: 440, bottom: 160, left: 40 }
const NARROW_INSETS: Insets = { top: 24, right: 20, bottom: 24, left: 20 }

type ReportTab = "fixes" | "parts" | "licenses" | "evidence" | "export"

export function Workbench({ children }: { children: ReactNode }) {
  const assemblyHandle = useRef<AssemblyHandle>(null)
  const stageRef = useRef<HTMLElement>(null)
  const detailsRef = useRef<HTMLDivElement>(null)
  const [example, setExample] = useState<SBOMReport | null>(null)
  const [explode, setExplode] = useState(0)
  const [lensName, setLensName] = useState<LensName>("risk")
  const [filter, setFilter] = useState<HeatStep | null>(null)
  const [selection, setSelection] = useState<string | null>(null)
  const [tab, setTab] = useState<ReportTab>("fixes")
  const [legendOpen, setLegendOpen] = useState(false)
  const isWide = useMediaQuery(WIDE_LAYOUT)

  const revealParts = useCallback((parts: AnalyzedPart[]) => {
    for (const part of parts) {
      assemblyHandle.current?.revealPart(
        part.id,
        heatValue(riskStep(part.level)),
      )
    }
  }, [])
  const { state, start, continueReview, showExample, reset } =
    useAnalysis(revealParts)

  const begin = useCallback(
    (load: SourceLoader, label: string, repository?: string) => {
      setSelection(null)
      setFilter(null)
      setLensName("risk")
      setTab("fixes")
      setExplode(0.18)
      window.scrollTo({ top: 0 })
      writeRepositoryParameter(repository ?? null)
      void start(load, label).then((succeeded) => {
        if (!succeeded) writeRepositoryParameter(null)
        setExplode(1)
      })
    },
    [start],
  )

  useEffect(() => {
    const controller = new AbortController()
    fetch("/example-report.json", { signal: controller.signal })
      .then((response) =>
        response.ok ? (response.json() as Promise<SBOMReport>) : null,
      )
      .then((report) => setExample(report))
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!example) return
    const timer = setTimeout(
      () => setExplode((current) => (current === 0 ? 1 : current)),
      500,
    )
    return () => clearTimeout(timer)
  }, [example])

  const openedFromLink = useRef(false)
  useEffect(() => {
    if (openedFromLink.current) return
    openedFromLink.current = true
    const parameter = new URLSearchParams(window.location.search).get("repo")
    const repository = parameter ? parseRepository(parameter) : null
    if (!repository) return
    const label = describeRepository(repository)
    queueMicrotask(() =>
      begin((signal) => fetchRepository(repository, signal), label, label),
    )
  }, [begin])

  const report = state.phase === "report" ? state.report : null
  const shownReport =
    report ??
    (state.phase === "idle" || state.phase === "review" ? example : null)
  const lens = LENSES.find((entry) => entry.name === lensName)!
  const runningNodes = state.phase === "running" ? state.nodes : null

  const nodes = useMemo(
    () =>
      shownReport ? nodesFromComponents(shownReport.components) : runningNodes,
    [shownReport, runningNodes],
  )
  const heat = useMemo(
    () =>
      shownReport
        ? new Map(
            shownReport.components.map((component) => [
              component.id,
              heatValue(lens.heatOf(component)),
            ]),
          )
        : null,
    [shownReport, lens],
  )
  const counts = useMemo(() => {
    const result = [0, 0, 0, 0, 0]
    for (const component of report?.components ?? []) {
      result[lens.heatOf(component)]! += 1
    }
    return result
  }, [report, lens])
  const componentById = useMemo(
    () =>
      new Map<string, Component>(
        report?.components.map((entry) => [entry.id, entry]),
      ),
    [report],
  )
  const selected = selection ? (componentById.get(selection) ?? null) : null
  const paths = useMemo(
    () =>
      selected
        ? introductionPaths(
            selected.id,
            (id) => componentById.get(id)?.dependents ?? [],
            (id) => componentById.get(id)?.direct ?? false,
            PATH_LIMIT,
          )
        : [],
    [selected, componentById],
  )
  const focus = useMemo<AssemblyFocus | null>(
    () =>
      selected
        ? {
            selection: selected.id,
            related: new Set([...paths.flat(), ...selected.dependencies]),
            route: paths,
          }
        : report && filter !== null
          ? {
              selection: null,
              related: new Set(
                report.components
                  .filter((component) => lens.heatOf(component) === filter)
                  .map((component) => component.id),
              ),
              route: [],
            }
          : null,
    [selected, paths, report, filter, lens],
  )
  const balloons = useMemo<Balloon[]>(() => {
    if (!shownReport) return NO_BALLOONS
    const toBalloon = (component: Component): Balloon => ({
      id: component.id,
      itemNumber: component.itemNumber,
      name: component.name,
    })
    if (selected) {
      return [...new Set(paths.flat())]
        .slice(0, BALLOON_LIMIT + 2)
        .flatMap((id) => componentById.get(id) ?? [])
        .map(toBalloon)
    }
    if (explode < 0.6 || filter !== null) return NO_BALLOONS
    const byId = new Map(
      shownReport.components.map((entry) => [entry.id, entry]),
    )
    return shownReport.remediation.steps
      .flatMap((step) => byId.get(step.componentId) ?? [])
      .slice(0, isWide ? BALLOON_LIMIT : BALLOON_LIMIT / 2)
      .map(toBalloon)
  }, [shownReport, selected, paths, componentById, explode, filter, isWide])

  const select = useCallback(
    (id: string | null) => {
      if (state.phase !== "report") return
      setSelection(id)
      if (id) setExplode(1)
    },
    [state.phase],
  )
  const selectAndShow = useCallback(
    (id: string) => {
      select(id)
      stageRef.current?.scrollIntoView({ block: "start" })
    },
    [select],
  )

  useEffect(() => {
    if (!selection) return
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelection(null)
    }
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [selection])

  const describePart = useCallback(
    (id: string): string | null => {
      const component = shownReport?.components.find((entry) => entry.id === id)
      if (!component) return null
      const brings = component.dependencies.length
      return `${component.direct ? "In your package.json" : "Brought in"}, ${brings === 0 ? "needs nothing else" : `needs ${formatCount(brings, "package")}`}. ${lens.label}: ${lens.steps[lens.heatOf(component)].toLowerCase()}`
    },
    [shownReport, lens],
  )

  const goHome = () => {
    setSelection(null)
    setFilter(null)
    setLegendOpen(false)
    setLensName("risk")
    setExplode(1)
    writeRepositoryParameter(null)
    reset()
    window.scrollTo({ top: 0 })
  }

  const insets = !isWide
    ? NARROW_INSETS
    : report
      ? REPORT_INSETS
      : state.phase === "running"
        ? RUNNING_INSETS
        : LANDING_INSETS

  const assemblyView = (
    <AssemblyView
      handle={assemblyHandle}
      nodes={nodes}
      revealed={shownReport !== null}
      heat={heat}
      explode={explode}
      explodeSpeed={report ? 7 : 1.9}
      spinning={!report}
      insets={insets}
      focus={focus}
      balloons={balloons}
      onSelect={select}
      describe={describePart}
      label={
        shownReport
          ? `Exploded view of ${shownReport.project.name} with ${shownReport.summary.totalComponents} packages. The package table below contains the same information.`
          : "Exploded view of the project while it is being analysed"
      }
    />
  )

  return (
    <>
      <SiteHeader onHome={goHome}>
        {state.phase === "report" && (
          <Button size="small" onClick={goHome}>
            New project
          </Button>
        )}
      </SiteHeader>

      <main>
        <section
          ref={stageRef}
          aria-label="Exploded view"
          className={cn(
            "relative flex flex-col",
            report
              ? "lg:h-[max(44rem,calc(100svh-4rem))]"
              : "lg:min-h-[max(43rem,calc(100svh-4rem))]",
          )}
        >
          <div
            className={cn(
              "relative order-2 h-80 lg:absolute lg:inset-0 lg:order-none lg:h-auto",
              state.phase === "running" && "h-80",
            )}
          >
            {assemblyView}
          </div>

          {(state.phase === "idle" || state.phase === "review") && (
            <div className="pointer-events-none relative z-10 px-5 pt-4 pb-6 md:px-8 lg:flex lg:flex-1 lg:flex-col lg:justify-center lg:pt-0 lg:pb-16">
              <div className="pointer-events-auto w-full max-w-[31rem]">
                <h1 className="text-6xl tracking-tight md:text-7xl">
                  Take your software apart.
                </h1>
                <p className="mt-4 mb-6 text-lg">
                  See every package inside your Node.js project, which of them
                  are a risk, and the exact commands that fix them.
                </p>
                {state.phase === "idle" ? (
                  <IntakePanel
                    error={state.error}
                    exampleReady={example !== null}
                    onStart={begin}
                    onExample={() => {
                      if (!example) return
                      showExample(example)
                      setTab("fixes")
                      setExplode(1)
                    }}
                  />
                ) : (
                  <div className="rounded-[3px] border border-edge bg-sheet p-5">
                    <h2 className="text-2xl">
                      {formatCount(state.privateCount, "package")} from a
                      private registry
                    </h2>
                    <p className="mt-2">
                      Looking them up would send their names to public services
                      such as npm and OSV. If your registry only mirrors npm,
                      you can include them.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        variant="primary"
                        onClick={() => continueReview(false)}
                      >
                        Leave them out
                      </Button>
                      <Button onClick={() => continueReview(true)}>
                        Look them up too
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {state.phase === "running" && (
            <div className="relative z-10 px-5 pt-4 pb-6 md:px-8 lg:flex lg:flex-1 lg:flex-col lg:justify-center lg:pb-16">
              <ProgressPanel progress={state.progress} onCancel={goHome} />
            </div>
          )}

          {report && (
            <>
              <div className="pointer-events-none relative z-10 px-5 pt-6 pb-2 md:px-8">
                <h1 className="max-w-4xl text-5xl tracking-tight md:text-6xl">
                  {describeOutcome(report)}
                </h1>
                <p className="pointer-events-auto mt-2 w-fit text-graphite">
                  Every part is a package. Click one for details, drag to turn.{" "}
                  <button
                    type="button"
                    aria-expanded={legendOpen}
                    onClick={() => setLegendOpen((current) => !current)}
                    className="cursor-pointer font-medium text-accent underline underline-offset-4"
                  >
                    {legendOpen
                      ? "Hide the shapes"
                      : "What do the shapes mean?"}
                  </button>
                </p>
                {legendOpen && (
                  <div className="pointer-events-auto mt-3 max-w-2xl rounded-[3px] border border-rule bg-sheet p-4">
                    <ShapeLegend compact />
                  </div>
                )}
              </div>
              <div className="relative z-10 order-3 px-5 py-4 md:px-8 lg:absolute lg:right-[26rem] lg:bottom-0 lg:left-0 lg:order-none lg:bg-linear-to-t lg:from-film lg:from-70% lg:to-transparent lg:pt-10">
                <StageControls
                  explode={explode}
                  lens={lens}
                  onExplode={setExplode}
                  counts={counts}
                  filter={filter}
                  onFilter={(step) => {
                    setFilter(step)
                    setSelection(null)
                  }}
                  onLens={(name) => {
                    setLensName(name)
                    setFilter(null)
                  }}
                  onZoom={(factor) =>
                    assemblyHandle.current?.changeZoom(factor)
                  }
                  onReset={() => assemblyHandle.current?.resetView()}
                />
              </div>
              <div className="relative z-10 order-4 mx-5 rounded-[3px] border border-rule bg-sheet md:mx-8 lg:absolute lg:top-6 lg:right-8 lg:order-none lg:mx-0 lg:flex lg:max-h-[calc(100%-3rem)] lg:w-96 lg:flex-col lg:overflow-hidden">
                {selected ? (
                  <PartInspector
                    key={selected.id}
                    component={selected}
                    step={
                      report.remediation.steps.find(
                        (entry) => entry.componentId === selected.id,
                      ) ?? null
                    }
                    paths={paths}
                    onSelect={select}
                    onClose={() => setSelection(null)}
                  />
                ) : (
                  <FixSummary
                    report={report}
                    onSelect={select}
                    onShowAll={() => {
                      setTab("fixes")
                      detailsRef.current?.scrollIntoView({ block: "start" })
                    }}
                  />
                )}
              </div>
            </>
          )}
        </section>

        {report && state.phase === "report" ? (
          <div ref={detailsRef} className="px-5 pt-8 pb-20 md:px-8">
            <TitleBlock report={report} isExample={state.isExample} />
            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value as ReportTab)}
              className="mt-10"
            >
              <TabsList aria-label="Report">
                <TabsTrigger value="fixes">Fix list</TabsTrigger>
                <TabsTrigger value="parts">All packages</TabsTrigger>
                <TabsTrigger value="licenses">Licenses</TabsTrigger>
                <TabsTrigger value="evidence">Audit evidence</TabsTrigger>
                <TabsTrigger value="export">Export</TabsTrigger>
              </TabsList>
              <TabsContent value="fixes">
                <FixList report={report} onSelect={selectAndShow} />
              </TabsContent>
              <TabsContent value="parts">
                <PartsList
                  components={report.components}
                  selection={selection}
                  onSelect={selectAndShow}
                />
              </TabsContent>
              <TabsContent value="licenses">
                <LicenseOverview
                  components={report.components}
                  onSelect={selectAndShow}
                />
              </TabsContent>
              <TabsContent value="evidence">
                <EvidencePanel report={report} />
              </TabsContent>
              <TabsContent value="export">
                <ExportPanel report={report} />
              </TabsContent>
            </Tabs>
          </div>
        ) : (
          children
        )}
      </main>
    </>
  )
}

function describeOutcome(report: SBOMReport): string {
  const { summary, remediation } = report
  const parts = `${formatCount(summary.totalComponents, "package")}.`
  const fixes = remediation.steps.filter(
    (step) => step.action !== "covered",
  ).length
  return fixes === 0
    ? `${parts} Nothing to fix.`
    : `${parts} ${formatCount(fixes, "thing")} to fix.`
}

function writeRepositoryParameter(repository: string | null): void {
  const url = new URL(window.location.href)
  if (repository) url.searchParams.set("repo", repository)
  else url.searchParams.delete("repo")
  window.history.replaceState(null, "", url)
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(true)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    const frame = requestAnimationFrame(update)
    media.addEventListener("change", update)
    return () => {
      cancelAnimationFrame(frame)
      media.removeEventListener("change", update)
    }
  }, [query])
  return matches
}
