import { TOOL_NAME, TOOL_VERSION } from "../version.js"

export type FetchOutcome<Data> =
  { status: "ok"; data: Data } | { status: "missing" } | { status: "failed" }

export interface RequestOptions {
  method?: "GET" | "POST"
  body?: unknown
  headers?: Record<string, string>
  timeout?: number
  cacheFor?: number
}

const RETRY_LIMIT = 3
const DEFAULT_TIMEOUT = 20_000
const CACHE_CHARACTER_BUDGET = 96_000_000

interface CacheEntry {
  expiresAt: number
  weight: number
  data: unknown
}

const responseCache = new Map<string, CacheEntry>()
let cachedCharacters = 0

function evict(key: string): void {
  const entry = responseCache.get(key)
  if (!entry) return
  cachedCharacters -= entry.weight
  responseCache.delete(key)
}

function readCache(key: string): CacheEntry | null {
  const entry = responseCache.get(key)
  if (!entry) return null
  if (entry.expiresAt < Date.now()) {
    evict(key)
    return null
  }
  responseCache.delete(key)
  responseCache.set(key, entry)
  return entry
}

function writeCache(
  key: string,
  data: unknown,
  weight: number,
  duration: number,
): void {
  evict(key)
  responseCache.set(key, { data, weight, expiresAt: Date.now() + duration })
  cachedCharacters += weight
  while (cachedCharacters > CACHE_CHARACTER_BUDGET) {
    const oldest = responseCache.keys().next().value
    if (oldest === undefined) break
    evict(oldest)
  }
}

export class HttpClient {
  private active = 0
  private readonly waiting: Array<() => void> = []
  private readonly inFlight = new Map<string, Promise<FetchOutcome<unknown>>>()

  constructor(
    private readonly concurrency: number,
    private readonly signal?: AbortSignal,
  ) {}

  get aborted(): boolean {
    return this.signal?.aborted ?? false
  }

  async json<Data>(
    url: string,
    options: RequestOptions = {},
    select: (value: unknown) => Data = (value) => value as Data,
  ): Promise<FetchOutcome<Data>> {
    const cached = options.cacheFor ? readCache(url) : null
    if (cached) return { status: "ok", data: cached.data as Data }
    if (options.body) return this.request(url, options, select)

    const running = this.inFlight.get(url)
    if (running) return running as Promise<FetchOutcome<Data>>
    const request = this.request(url, options, select)
    this.inFlight.set(url, request)
    try {
      return await request
    } finally {
      this.inFlight.delete(url)
    }
  }

  private async request<Data>(
    url: string,
    options: RequestOptions,
    select: (value: unknown) => Data,
  ): Promise<FetchOutcome<Data>> {
    await this.acquire()
    try {
      for (let attempt = 1; attempt <= RETRY_LIMIT; attempt += 1) {
        this.signal?.throwIfAborted()
        let retryAfter = 250 * 2 ** attempt
        try {
          const response = await fetch(url, {
            method: options.method ?? "GET",
            headers: {
              accept: "application/json",
              "user-agent": `${TOOL_NAME}/${TOOL_VERSION}`,
              ...(options.body ? { "content-type": "application/json" } : {}),
              ...options.headers,
            },
            body: options.body ? JSON.stringify(options.body) : undefined,
            signal: AbortSignal.any([
              AbortSignal.timeout(options.timeout ?? DEFAULT_TIMEOUT),
              ...(this.signal ? [this.signal] : []),
            ]),
          })
          if (response.ok) {
            const text = await response.text()
            const data = select(JSON.parse(text))
            if (options.cacheFor) {
              writeCache(url, data, text.length, options.cacheFor)
            }
            return { status: "ok", data }
          }
          await response.body?.cancel()
          if (response.status === 404 || response.status === 410) {
            return { status: "missing" }
          }
          if (response.status !== 429 && response.status < 500) {
            return { status: "failed" }
          }
          const header = Number(response.headers.get("retry-after"))
          if (header > 0) retryAfter = Math.min(header * 1000, 8_000)
        } catch (error) {
          if (this.signal?.aborted) throw error
        }
        if (attempt < RETRY_LIMIT) {
          await new Promise((resolve) => setTimeout(resolve, retryAfter))
        }
      }
      return { status: "failed" }
    } finally {
      this.release()
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.concurrency) {
      this.active += 1
      return
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve))
  }

  private release(): void {
    const next = this.waiting.shift()
    if (next) next()
    else this.active -= 1
  }
}

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
