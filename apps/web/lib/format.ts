import { packageUrl } from "@billofmaterial/sbom-core"

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
})

export function formatDate(value: string | null): string {
  return value ? dateFormat.format(new Date(value)) : "Unknown"
}

export function formatCompact(value: number): string {
  return compactFormat.format(value)
}

export function formatCount(
  value: number,
  singular: string,
  multiple = `${singular}s`,
): string {
  return `${value.toLocaleString("en-US")} ${value === 1 ? singular : multiple}`
}

export function npmPageUrl(name: string, version: string): string {
  return `https://www.npmjs.com/package/${name}/v/${encodeURIComponent(version)}`
}

export { packageUrl }
