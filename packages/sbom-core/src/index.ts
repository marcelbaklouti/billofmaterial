import { analyzeProject } from "./analyze.js"
import { parseProject } from "./project.js"
import type { AnalysisOptions, SBOMReport, SourceFile } from "./types.js"

export { analyzeProject, DEFAULT_COMPONENT_LIMIT } from "./analyze.js"
export { compareSeverity } from "./cvss.js"
export { ProjectError, type ProjectErrorCode } from "./errors.js"
export { toCSV } from "./exporters/csv.js"
export { toCycloneDX } from "./exporters/cyclonedx.js"
export { packageUrl, reportFileName } from "./exporters/identifiers.js"
export { toMarkdown } from "./exporters/markdown.js"
export { toSPDX } from "./exporters/spdx.js"
export { formatBytes } from "./format.js"
export { indexGraph, introductionPaths } from "./graph.js"
export { LICENSE_CATEGORY_LABELS } from "./license.js"
export { isIgnoredDirectory, isRelevantFile, parseProject } from "./project.js"
export {
  compareRisk,
  majorsBehind,
  meetsRiskLevel,
  RISK_LEVELS,
} from "./risk.js"
export { TOOL_NAME, TOOL_URL, TOOL_VERSION } from "./version.js"
export type * from "./types.js"

export function generateSBOM(
  files: SourceFile[],
  options?: AnalysisOptions,
): Promise<SBOMReport> {
  return analyzeProject(parseProject(files), options)
}
