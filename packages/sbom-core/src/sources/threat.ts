import { asRecord, asString } from "../lockfiles/shared.js"
import { DAY, HOUR, type HttpClient } from "./http.js"

const EPSS_URL = "https://api.first.org/data/v1/epss"
const KEV_URL =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json"
const EPSS_BATCH = 60

export async function fetchExploitProbabilities(
  http: HttpClient,
  identifiers: string[],
): Promise<{ probabilities: Map<string, number>; failed: number }> {
  const probabilities = new Map<string, number>()
  const unique = [...new Set(identifiers)].sort()
  const batches: string[][] = []
  for (let index = 0; index < unique.length; index += EPSS_BATCH) {
    batches.push(unique.slice(index, index + EPSS_BATCH))
  }
  let failed = 0
  await Promise.all(
    batches.map(async (batch) => {
      const outcome = await http.json<unknown[]>(
        `${EPSS_URL}?cve=${batch.join(",")}`,
        { cacheFor: 6 * HOUR },
        (value) => {
          const data = asRecord(value).data
          return Array.isArray(data) ? data : []
        },
      )
      if (outcome.status !== "ok") {
        failed += batch.length
        return
      }
      for (const raw of outcome.data) {
        const entry = asRecord(raw)
        const identifier = asString(entry.cve)
        const probability = Number(entry.epss)
        if (identifier && Number.isFinite(probability)) {
          probabilities.set(identifier, probability)
        }
      }
    }),
  )
  return { probabilities, failed }
}

export async function fetchKnownExploited(
  http: HttpClient,
): Promise<Set<string> | null> {
  const outcome = await http.json(KEV_URL, { cacheFor: DAY }, (value) => {
    const entries = asRecord(value).vulnerabilities
    return new Set(
      (Array.isArray(entries) ? entries : []).flatMap((entry) => {
        const identifier = asString(asRecord(entry).cveID)
        return identifier ? [identifier] : []
      }),
    )
  })
  return outcome.status === "ok" ? outcome.data : null
}
