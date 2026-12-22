import { asRecord } from "../lockfiles/shared.js"
import { HOUR, type HttpClient } from "./http.js"

const DOWNLOADS_URL = "https://api.npmjs.org/downloads/point/last-week"
const BULK_LIMIT = 128

export interface DownloadResult {
  downloads: Map<string, number>
  requested: number
  failed: number
}

export async function fetchWeeklyDownloads(
  http: HttpClient,
  names: string[],
  scopedNames: Set<string>,
): Promise<DownloadResult> {
  const downloads = new Map<string, number>()
  const unscoped = [
    ...new Set(names.filter((name) => !name.startsWith("@"))),
  ].sort()
  const batches: string[][] = []
  for (let index = 0; index < unscoped.length; index += BULK_LIMIT) {
    batches.push(unscoped.slice(index, index + BULK_LIMIT))
  }
  for (const name of [...scopedNames].sort()) batches.push([name])

  let failed = 0
  await Promise.all(
    batches.map(async (batch) => {
      const outcome = await http.json<Record<string, unknown>>(
        `${DOWNLOADS_URL}/${batch.join(",")}`,
        { cacheFor: 6 * HOUR },
        asRecord,
      )
      if (outcome.status === "failed") {
        failed += batch.length
        return
      }
      if (outcome.status === "missing") return
      for (const name of batch) {
        const entry =
          batch.length === 1 ? outcome.data : asRecord(outcome.data[name])
        if (typeof entry.downloads === "number") {
          downloads.set(name, entry.downloads)
        }
      }
    }),
  )
  return { downloads, requested: unscoped.length + scopedNames.size, failed }
}
