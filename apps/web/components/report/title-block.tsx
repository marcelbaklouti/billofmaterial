import {
  formatBytes,
  type SBOMReport,
  type SourceName,
} from "@billofmaterial/sbom-core"

import { formatDate } from "@/lib/format"

const SOURCE_LABELS: Record<SourceName, string> = {
  osv: "the OSV vulnerability database",
  npm: "the npm registry",
  depsdev: "deps.dev",
  downloads: "npm download counts",
  epss: "EPSS exploit likelihood",
  kev: "the CISA list of exploited vulnerabilities",
}

export function TitleBlock({
  report,
  isExample,
}: {
  report: SBOMReport
  isExample: boolean
}) {
  const { project, summary, workspaces } = report
  const incomplete = report.sources.filter(
    (source) => source.state === "partial" || source.state === "unavailable",
  )
  const cells: Array<[string, string]> = [
    [
      "Project",
      `${project.name}${project.version ? ` ${project.version}` : ""}`,
    ],
    [
      "Packages",
      `${summary.directComponents} direct, ${summary.transitiveComponents} brought in`,
    ],
    [
      "Goes to production",
      `${summary.productionComponents} of ${summary.totalComponents}`,
    ],
    [
      "Versions from",
      project.lockfileName ?? "npm registry, no lockfile given",
    ],
    ...(workspaces.length > 1
      ? [["Workspaces", String(workspaces.length)] as [string, string]]
      : []),
    ["Unpacked size, all platforms", formatBytes(summary.installSize)],
    ["Checked on", formatDate(report.generatedAt)],
  ]
  return (
    <div>
      <dl className="grid grid-cols-2 border-t border-l border-ink/60 bg-sheet md:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        {cells.map(([label, value]) => (
          <div
            key={label}
            className="border-r border-b border-ink/60 px-3 py-2"
          >
            <dt className="text-sm text-graphite">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {isExample && (
        <p className="mt-3">
          This is an example: a made-up shop backend with dependencies from
          2021. Its data was real on the date shown.
        </p>
      )}
      {incomplete.length > 0 && (
        <p
          role="alert"
          className="mt-3 border-l-3 border-heat-high bg-sheet py-2 pl-3"
        >
          Incomplete result. Some lookups failed at{" "}
          {incomplete.map((source) => SOURCE_LABELS[source.name]).join(", ")}.
          Run the analysis again before you rely on this report.
        </p>
      )}
      {project.resolution === "registry" && (
        <p className="mt-3 max-w-prose text-graphite">
          Without a lockfile, these are the versions a fresh install would get
          today. Add your lockfile to see what is really installed.
        </p>
      )}
    </div>
  )
}
