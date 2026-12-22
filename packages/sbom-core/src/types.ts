export type PackageManager = "npm" | "pnpm" | "yarn" | "bun"

export type DependencyScope = "production" | "development"

export type DependencyKind =
  "dependencies" | "devDependencies" | "optionalDependencies"

export type PackageOrigin = "npm" | "private-registry" | "git" | "local" | "url"

export interface SourceFile {
  path: string
  content: string
}

export interface PackageManifest {
  name?: string
  version?: string
  description?: string
  license?: string
  private?: boolean
  homepage?: string
  packageManager?: string
  repository?: string | { url?: string }
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
  workspaces?: string[] | { packages?: string[] }
}

export interface DirectDependency {
  name: string
  range: string
  kind: DependencyKind
  packageId: string | null
}

export interface Workspace {
  name: string
  version: string | null
  path: string
  dependencies: DirectDependency[]
}

export interface GraphPackage {
  id: string
  name: string
  version: string
  origin: PackageOrigin
  integrity: string | null
  hasInstallScript: boolean
  dependencies: string[]
}

export interface ProjectGraph {
  name: string
  version: string | null
  license: string | null
  packageManager: PackageManager
  resolution: "lockfile" | "registry" | "pending"
  lockfileName: string | null
  workspaces: Workspace[]
  packages: GraphPackage[]
  overrides: Record<string, string>
  unresolved: KnownUnknown[]
}

export interface KnownUnknown {
  name: string
  version: string
  reason: string
  category: "private" | "not-found" | "unsupported" | "source-unavailable"
}

export type Severity = "critical" | "high" | "moderate" | "low" | "unknown"

export interface Vulnerability {
  id: string
  aliases: string[]
  summary: string
  severity: Severity
  cvssScore: number | null
  cvssVector: string | null
  cweIds: string[]
  fixedIn: string | null
  url: string
  publishedAt: string | null
  exploitProbability: number | null
  knownExploited: boolean
  malicious: boolean
}

export type RiskLevel = "none" | "low" | "medium" | "high" | "critical"

export type RiskFactorKind =
  | "malware"
  | "vulnerability"
  | "exploited"
  | "exploit-likelihood"
  | "deprecated"
  | "stale"
  | "fresh-release"
  | "install-script"
  | "license"
  | "low-adoption"
  | "scorecard"
  | "outdated"

export interface RiskFactor {
  kind: RiskFactorKind
  label: string
  points: number
}

export interface RiskAssessment {
  score: number
  level: RiskLevel
  factors: RiskFactor[]
}

export type LicenseCategory =
  | "permissive"
  | "weak-copyleft"
  | "strong-copyleft"
  | "network-copyleft"
  | "restricted"
  | "unknown"

export interface LicenseInfo {
  expression: string | null
  category: LicenseCategory
}

export interface Supplier {
  name: string
  url: string | null
}

export interface Component {
  itemNumber: number
  id: string
  name: string
  version: string
  origin: PackageOrigin
  scope: DependencyScope
  direct: boolean
  depth: number
  dependencies: string[]
  dependents: string[]
  workspaces: string[]
  description: string | null
  license: LicenseInfo
  homepage: string | null
  repository: string | null
  supplier: Supplier | null
  integrity: string | null
  shasum: string | null
  installSize: number | null
  publishedAt: string | null
  latestVersion: string | null
  latestPublishedAt: string | null
  weeklyDownloads: number | null
  scorecard: number | null
  deprecated: string | null
  hasInstallScript: boolean
  hasProvenance: boolean
  vulnerabilities: Vulnerability[]
  risk: RiskAssessment
  metadataAvailable: boolean
}

export type VersionChange = "patch" | "minor" | "major" | "none"

export type RemediationAction =
  | "upgrade"
  | "covered"
  | "refresh"
  | "override"
  | "replace"
  | "remove"
  | "monitor"

export interface RemediationTarget {
  workspaceName: string
  workspacePath: string
  kind: DependencyKind
  range: string
}

export interface RemediationStep {
  componentId: string
  name: string
  fromVersion: string
  toVersion: string | null
  action: RemediationAction
  change: VersionChange
  level: RiskLevel
  reason: string
  resolves: string[]
  unresolved: string[]
  verified: boolean
  introducedBy: string[][]
  covers: string[]
  coveredBy: string[]
  targets: RemediationTarget[]
}

export interface RemediationPlan {
  steps: RemediationStep[]
  commands: string[]
  overrides: {
    file: string
    snippet: string
    command: string
    note: string | null
  } | null
}

export type SourceName =
  "osv" | "npm" | "depsdev" | "downloads" | "epss" | "kev"

export type SourceState = "complete" | "partial" | "unavailable" | "skipped"

export interface SourceStatus {
  name: SourceName
  state: SourceState
  requested: number
  failed: number
}

export interface EvidenceCheck {
  id: string
  title: string
  references: string[]
  status: "pass" | "attention" | "fail"
  findings: string[]
}

export interface ReportSummary {
  totalComponents: number
  directComponents: number
  transitiveComponents: number
  productionComponents: number
  developmentComponents: number
  maximumDepth: number
  installSize: number
  installSizeCoverage: number
  riskLevels: Record<RiskLevel, number>
  vulnerabilities: Record<Severity, number> & {
    total: number
    componentsAffected: number
  }
  licenseCategories: Record<LicenseCategory, number>
  deprecated: number
  outdatedDirect: number
  installScripts: number
}

export interface SBOMReport {
  schemaVersion: 1
  serialNumber: string
  toolVersion: string
  generatedAt: string
  project: {
    name: string
    version: string | null
    license: string | null
    packageManager: PackageManager
    resolution: "lockfile" | "registry"
    lockfileName: string | null
  }
  workspaces: Workspace[]
  components: Component[]
  summary: ReportSummary
  remediation: RemediationPlan
  evidence: EvidenceCheck[]
  knownUnknowns: KnownUnknown[]
  sources: SourceStatus[]
}

export type AnalysisStage =
  "resolving" | "vulnerabilities" | "inspecting" | "remediation"

export type AnalysisEvent =
  | { type: "stage"; stage: AnalysisStage; message: string }
  | { type: "resolving"; resolved: number; queued: number }
  | { type: "graph"; graph: ProjectGraph }
  | {
      type: "component"
      id: string
      level: RiskLevel
      completed: number
      total: number
    }
  | { type: "complete"; report: SBOMReport }

export interface AnalysisOptions {
  includeDevelopment?: boolean
  concurrency?: number
  maximumComponents?: number
  signal?: AbortSignal
  onEvent?: (event: AnalysisEvent) => void
}
