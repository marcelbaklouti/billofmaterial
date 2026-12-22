import { asRecord, asString } from "../lockfiles/shared.js"
import { DAY, HOUR, type FetchOutcome, type HttpClient } from "./http.js"

const DEPSDEV_URL = "https://api.deps.dev/v3"

export interface ReleaseHistory {
  latestVersion: string | null
  latestDeprecated: boolean
  publishedAt: Record<string, string>
}

export function fetchReleaseHistory(
  http: HttpClient,
  name: string,
): Promise<FetchOutcome<ReleaseHistory>> {
  return http.json(
    `${DEPSDEV_URL}/systems/npm/packages/${encodeURIComponent(name)}`,
    { cacheFor: 6 * HOUR },
    (value) => {
      const history: ReleaseHistory = {
        latestVersion: null,
        latestDeprecated: false,
        publishedAt: {},
      }
      const versions = asRecord(value).versions
      for (const raw of Array.isArray(versions) ? versions : []) {
        const entry = asRecord(raw)
        const version = asString(asRecord(entry.versionKey).version)
        if (!version) continue
        const publishedAt = asString(entry.publishedAt)
        if (publishedAt) history.publishedAt[version] = publishedAt
        if (entry.isDefault === true) {
          history.latestVersion = version
          history.latestDeprecated = entry.isDeprecated === true
        }
      }
      return history
    },
  )
}

export function scorecardProject(repository: string | null): string | null {
  const match =
    /^https?:\/\/(github\.com|gitlab\.com)\/([\w.-]+)\/([\w.-]+)/.exec(
      repository ?? "",
    )
  return match ? `${match[1]}/${match[2]}/${match[3]}`.toLowerCase() : null
}

export function fetchScorecard(
  http: HttpClient,
  project: string,
): Promise<FetchOutcome<number | null>> {
  return http.json(
    `${DEPSDEV_URL}/projects/${encodeURIComponent(project)}`,
    { cacheFor: DAY },
    (value) => {
      const score = asRecord(asRecord(value).scorecard).overallScore
      return typeof score === "number" && score >= 0 ? score : null
    },
  )
}
