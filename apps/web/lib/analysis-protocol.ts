import type {
  AnalysisStage,
  RiskLevel,
  SBOMReport,
} from "@billofmaterial/sbom-core"
import { z } from "zod"

const PACKAGE_NAME = /^(?:@[^\s/@%]+\/)?[^\s/@%]+$/

const packageName = z.string().min(1).max(214).regex(PACKAGE_NAME)
const packageReference = z.string().min(3).max(600)
const shortText = z.string().max(400)

const directDependency = z.object({
  name: packageName,
  range: shortText,
  kind: z.enum(["dependencies", "devDependencies", "optionalDependencies"]),
  packageId: packageReference.nullable(),
})

export const projectGraphSchema = z.object({
  name: shortText,
  version: shortText.nullable(),
  license: shortText.nullable(),
  packageManager: z.enum(["npm", "pnpm", "yarn", "bun"]),
  resolution: z.enum(["lockfile", "pending"]),
  lockfileName: shortText.nullable(),
  workspaces: z
    .array(
      z.object({
        name: shortText,
        version: shortText.nullable(),
        path: shortText,
        dependencies: z.array(directDependency).max(2_000),
      }),
    )
    .min(1)
    .max(1_000),
  packages: z
    .array(
      z.object({
        id: packageReference,
        name: packageName,
        version: shortText,
        origin: z.enum(["npm", "private-registry", "git", "local", "url"]),
        integrity: shortText.nullable(),
        hasInstallScript: z.boolean(),
        dependencies: z.array(packageReference).max(2_000),
      }),
    )
    .max(5_000),
  overrides: z.record(z.string().max(400), shortText),
  unresolved: z
    .array(
      z.object({
        name: shortText,
        version: shortText,
        reason: shortText,
        category: z.enum([
          "private",
          "not-found",
          "unsupported",
          "source-unavailable",
        ]),
      }),
    )
    .max(5_000),
})

export interface AnalyzedPart {
  id: string
  level: RiskLevel
}

export type StreamMessage =
  | { type: "stage"; stage: AnalysisStage }
  | { type: "resolving"; resolved: number }
  | {
      type: "graph"
      nodes: Array<{
        id: string
        name: string
        dependencies: number[]
        direct: boolean
        production: boolean
      }>
    }
  | { type: "parts"; parts: AnalyzedPart[]; completed: number; total: number }
  | { type: "complete"; report: SBOMReport }
  | { type: "error"; message: string }
