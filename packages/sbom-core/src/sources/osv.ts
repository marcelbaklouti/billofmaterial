import semver from "semver"

import {
  scoreFromVector,
  severityFromLabel,
  severityFromScore,
} from "../cvss.js"
import { asRecord, asString } from "../lockfiles/shared.js"
import type { Vulnerability } from "../types.js"
import { HOUR, type HttpClient } from "./http.js"
import { readWebUrl } from "./registry.js"

const OSV_URL = "https://api.osv.dev/v1"
const BATCH_LIMIT = 500
const PAGE_LIMIT = 20

export interface PackageQuery {
  id: string
  name: string
  version: string
}

export interface VulnerabilityLookup {
  vulnerabilities: Map<string, Vulnerability[]>
  requested: number
  failedIds: Set<string>
}

interface AdvisoryRecord {
  id: string
  aliases: string[]
  summary: string
  severityLabel: string | null
  vector: string | null
  cweIds: string[]
  url: string
  publishedAt: string | null
  withdrawn: boolean
  affected: Array<{
    name: string
    events: Array<{ introduced: string | null; fixed: string | null }>
  }>
}

export async function lookupVulnerabilities(
  http: HttpClient,
  queries: PackageQuery[],
): Promise<VulnerabilityLookup> {
  const identifiers = new Map<string, string[]>()
  const failedIds = new Set<string>()
  const batches: PackageQuery[][] = []
  for (let index = 0; index < queries.length; index += BATCH_LIMIT) {
    batches.push(queries.slice(index, index + BATCH_LIMIT))
  }
  await Promise.all(
    batches.map((batch) => queryBatch(http, batch, identifiers, failedIds)),
  )

  const advisoryIds = [...new Set([...identifiers.values()].flat())]
  const advisories = new Map<string, AdvisoryRecord | null>()
  await Promise.all(
    advisoryIds.map(async (id) => {
      const outcome = await http.json(
        `${OSV_URL}/vulns/${encodeURIComponent(id)}`,
        { cacheFor: 6 * HOUR },
        readAdvisory,
      )
      if (outcome.status === "ok") advisories.set(id, outcome.data)
    }),
  )

  const vulnerabilities = new Map<string, Vulnerability[]>()
  for (const query of queries) {
    const found: Vulnerability[] = []
    for (const id of identifiers.get(query.id) ?? []) {
      const advisory = advisories.get(id)
      if (!advisory) {
        failedIds.add(query.id)
        found.push(unavailableAdvisory(id))
        continue
      }
      if (!advisory.withdrawn) found.push(toVulnerability(advisory, query))
    }
    if (found.length > 0) vulnerabilities.set(query.id, mergeAliases(found))
  }
  return { vulnerabilities, requested: queries.length, failedIds }
}

async function queryBatch(
  http: HttpClient,
  batch: PackageQuery[],
  identifiers: Map<string, string[]>,
  failedIds: Set<string>,
): Promise<void> {
  let pending = batch.map((query) => ({
    query,
    pageToken: null as string | null,
  }))
  for (let page = 0; page < PAGE_LIMIT && pending.length > 0; page += 1) {
    const outcome = await http.json<unknown[]>(
      `${OSV_URL}/querybatch`,
      {
        method: "POST",
        body: {
          queries: pending.map(({ query, pageToken }) => ({
            package: { name: query.name, ecosystem: "npm" },
            version: query.version,
            ...(pageToken ? { page_token: pageToken } : {}),
          })),
        },
      },
      (value) => {
        const results = asRecord(value).results
        return Array.isArray(results) ? results : []
      },
    )
    if (outcome.status !== "ok") {
      for (const { query } of pending) failedIds.add(query.id)
      return
    }
    const next: typeof pending = []
    pending.forEach(({ query }, index) => {
      const result = asRecord(outcome.data[index])
      const found = (Array.isArray(result.vulns) ? result.vulns : []).flatMap(
        (entry) => {
          const id = asString(asRecord(entry).id)
          return id ? [id] : []
        },
      )
      if (found.length > 0) {
        identifiers.set(query.id, [
          ...(identifiers.get(query.id) ?? []),
          ...found,
        ])
      }
      const pageToken = asString(result.next_page_token)
      if (pageToken) next.push({ query, pageToken })
    })
    pending = next
  }
}

function readAdvisory(value: unknown): AdvisoryRecord {
  const document = asRecord(value)
  const details = asRecord(document.database_specific)
  const id = asString(document.id) ?? "UNKNOWN"
  const vectors = (Array.isArray(document.severity) ? document.severity : [])
    .map(asRecord)
    .flatMap((entry) => {
      const score = asString(entry.score)
      return score ? [score] : []
    })
  const references = (
    Array.isArray(document.references) ? document.references : []
  ).map(asRecord)
  const advisoryReference =
    references.find((entry) => entry.type === "ADVISORY") ?? references[0]
  return {
    id,
    aliases: Array.isArray(document.aliases)
      ? document.aliases.filter(
          (alias): alias is string => typeof alias === "string",
        )
      : [],
    summary:
      asString(document.summary) ??
      asString(document.details)
        ?.split("\n")
        .find((line) => line.trim())
        ?.slice(0, 200) ??
      "No summary published",
    severityLabel: asString(details.severity),
    vector:
      vectors.find((vector) => vector.startsWith("CVSS:3")) ??
      vectors[0] ??
      null,
    cweIds: Array.isArray(details.cwe_ids)
      ? details.cwe_ids.filter((cwe): cwe is string => typeof cwe === "string")
      : [],
    url: id.startsWith("GHSA-")
      ? `https://github.com/advisories/${id}`
      : (readWebUrl(asString(advisoryReference?.url)) ??
        `https://osv.dev/vulnerability/${id}`),
    publishedAt: asString(document.published),
    withdrawn: Boolean(document.withdrawn),
    affected: (Array.isArray(document.affected) ? document.affected : [])
      .map(asRecord)
      .map((entry) => ({
        name: asString(asRecord(entry.package).name) ?? "",
        events: (Array.isArray(entry.ranges) ? entry.ranges : [])
          .map(asRecord)
          .filter((range) => range.type === "SEMVER")
          .flatMap((range) => (Array.isArray(range.events) ? range.events : []))
          .map(asRecord)
          .map((event) => ({
            introduced: asString(event.introduced),
            fixed: asString(event.fixed),
          })),
      })),
  }
}

function toVulnerability(
  advisory: AdvisoryRecord,
  query: PackageQuery,
): Vulnerability {
  const cvssScore = advisory.vector ? scoreFromVector(advisory.vector) : null
  const malicious = [advisory.id, ...advisory.aliases].some((id) =>
    id.startsWith("MAL-"),
  )
  return {
    id: advisory.id,
    aliases: advisory.aliases,
    summary: advisory.summary,
    severity: malicious
      ? "critical"
      : (severityFromLabel(advisory.severityLabel) ??
        severityFromScore(cvssScore)),
    cvssScore,
    cvssVector: advisory.vector,
    cweIds: advisory.cweIds,
    fixedIn: findFixedVersion(advisory, query),
    url: advisory.url,
    publishedAt: advisory.publishedAt,
    exploitProbability: null,
    knownExploited: false,
    malicious,
  }
}

function findFixedVersion(
  advisory: AdvisoryRecord,
  query: PackageQuery,
): string | null {
  if (!semver.valid(query.version)) return null
  const candidates = advisory.affected
    .filter((entry) => entry.name === query.name)
    .flatMap((entry) => {
      const fixes: string[] = []
      let introduced: string | null = null
      for (const event of entry.events) {
        if (event.introduced !== null) introduced = event.introduced
        if (event.fixed === null || introduced === null) continue
        const start = introduced === "0" ? "0.0.0-0" : introduced
        if (
          semver.valid(start) &&
          semver.valid(event.fixed) &&
          semver.gte(query.version, start) &&
          semver.lt(query.version, event.fixed)
        ) {
          fixes.push(event.fixed)
        }
      }
      return fixes
    })
  return candidates.sort(semver.compare)[0] ?? null
}

function unavailableAdvisory(id: string): Vulnerability {
  return {
    id,
    aliases: [],
    summary: "Advisory details could not be loaded",
    severity: id.startsWith("MAL-") ? "critical" : "unknown",
    cvssScore: null,
    cvssVector: null,
    cweIds: [],
    fixedIn: null,
    url: `https://osv.dev/vulnerability/${id}`,
    publishedAt: null,
    exploitProbability: null,
    knownExploited: false,
    malicious: id.startsWith("MAL-"),
  }
}

function mergeAliases(vulnerabilities: Vulnerability[]): Vulnerability[] {
  const merged: Vulnerability[] = []
  const prioritized = [...vulnerabilities].sort(
    (left, right) =>
      Number(right.id.startsWith("GHSA-")) -
      Number(left.id.startsWith("GHSA-")),
  )
  for (const vulnerability of prioritized) {
    const identifiers = new Set([vulnerability.id, ...vulnerability.aliases])
    const existing = merged.find((entry) =>
      [entry.id, ...entry.aliases].some((id) => identifiers.has(id)),
    )
    if (!existing) {
      merged.push(vulnerability)
      continue
    }
    existing.aliases = [
      ...new Set([...existing.aliases, ...identifiers]),
    ].filter((id) => id !== existing.id)
    if (vulnerability.malicious) {
      existing.malicious = true
      existing.severity = "critical"
    }
    existing.fixedIn ??= vulnerability.fixedIn
  }
  return merged
}
