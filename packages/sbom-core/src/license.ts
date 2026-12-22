import licenseExceptions from "spdx-exceptions/index.json" with { type: "json" }
import deprecatedLicenseIds from "spdx-license-ids/deprecated.json" with { type: "json" }
import licenseIds from "spdx-license-ids/index.json" with { type: "json" }

import type { LicenseCategory, LicenseInfo } from "./types.js"

const CATEGORY_RANK: Record<LicenseCategory, number> = {
  permissive: 0,
  "weak-copyleft": 1,
  "strong-copyleft": 2,
  "network-copyleft": 3,
  restricted: 4,
  unknown: 5,
}

const PERMISSIVE = new Set(
  [
    "0BSD",
    "AFL-2.1",
    "AFL-3.0",
    "Apache-1.1",
    "Apache-2.0",
    "Artistic-2.0",
    "BlueOak-1.0.0",
    "BSD",
    "BSD-1-Clause",
    "BSD-2-Clause",
    "BSD-2-Clause-Patent",
    "BSD-3-Clause",
    "BSD-3-Clause-Clear",
    "BSL-1.0",
    "CC-BY-3.0",
    "CC-BY-4.0",
    "CC0-1.0",
    "ISC",
    "MIT",
    "MIT-0",
    "MITNFA",
    "MS-PL",
    "NCSA",
    "OFL-1.1",
    "Public Domain",
    "PostgreSQL",
    "Python-2.0",
    "Unicode-3.0",
    "Unicode-DFS-2016",
    "Unlicense",
    "UPL-1.0",
    "W3C",
    "W3C-20150513",
    "WTFPL",
    "X11",
    "Zlib",
    "ZPL-2.1",
  ].map((name) => name.toLowerCase()),
)

const PATTERNS: Array<[RegExp, LicenseCategory]> = [
  [/^(agpl|sspl|osl|eupl|rpl)-/, "network-copyleft"],
  [/^(lgpl|mpl|epl|cddl|cpl|ms-rl|erpl)-/, "weak-copyleft"],
  [/^(gpl-|cc-by-sa-|cecill-2)/, "strong-copyleft"],
  [/^cc-by-(nc|nd)/, "restricted"],
  [
    /^(busl-|elastic-|polyform-|unlicensed$|proprietary|commons-clause|fsl-)/,
    "restricted",
  ],
]

const NORMALIZED_NAMES: Record<string, string> = {
  "apache 2.0": "Apache-2.0",
  "apache license 2.0": "Apache-2.0",
  "apache license, version 2.0": "Apache-2.0",
  "apache-2": "Apache-2.0",
  apache2: "Apache-2.0",
  "bsd-3": "BSD-3-Clause",
  "bsd-2": "BSD-2-Clause",
  "bsd 3-clause": "BSD-3-Clause",
  "bsd 2-clause": "BSD-2-Clause",
  "mit license": "MIT",
  "the mit license": "MIT",
  "mit/x11": "MIT",
  "(mit)": "MIT",
}

export function classifyLicense(raw: string | null): LicenseInfo {
  if (!raw) return { expression: null, category: "unknown" }
  const expression = NORMALIZED_NAMES[raw.trim().toLowerCase()] ?? raw.trim()
  return { expression, category: evaluate(tokenize(expression)) }
}

function classifyIdentifier(identifier: string): LicenseCategory {
  const name = identifier.toLowerCase().replace(/\+$/, "")
  if (PERMISSIVE.has(name)) return "permissive"
  return PATTERNS.find(([pattern]) => pattern.test(name))?.[1] ?? "unknown"
}

function tokenize(expression: string): string[] {
  if (/^see licen[sc]e in/i.test(expression)) return [expression]
  if (PERMISSIVE.has(expression.toLowerCase())) return [expression]
  return expression.match(/\(|\)|[^\s()]+/g) ?? []
}

function evaluate(tokens: string[]): LicenseCategory {
  let position = 0

  const parseAlternatives = (): LicenseCategory => {
    let category = parseConjunction()
    while (tokens[position]?.toUpperCase() === "OR") {
      position += 1
      const next = parseConjunction()
      if (CATEGORY_RANK[next] < CATEGORY_RANK[category]) category = next
    }
    return category
  }

  const parseConjunction = (): LicenseCategory => {
    let category = parseTerm()
    while (tokens[position]?.toUpperCase() === "AND") {
      position += 1
      const next = parseTerm()
      if (CATEGORY_RANK[next] > CATEGORY_RANK[category]) category = next
    }
    return category
  }

  const parseTerm = (): LicenseCategory => {
    const token = tokens[position]
    position += 1
    if (token === undefined || token === ")") return "unknown"
    if (token === "(") {
      const category = parseAlternatives()
      if (tokens[position] !== ")") return "unknown"
      position += 1
      return category
    }
    const category = classifyIdentifier(token)
    if (tokens[position]?.toUpperCase() === "WITH") {
      position += 2
      return category === "strong-copyleft" ? "weak-copyleft" : category
    }
    return category
  }

  const category = parseAlternatives()
  return position >= tokens.length ? category : "unknown"
}

const SPDX_IDENTIFIERS = new Set<string>([
  ...licenseIds,
  ...deprecatedLicenseIds,
])
const SPDX_EXCEPTIONS = new Set<string>(licenseExceptions)

export function isSpdxIdentifier(value: string): boolean {
  return SPDX_IDENTIFIERS.has(value)
}

export function isSpdxExpression(value: string): boolean {
  const tokens = value.match(/\(|\)|[^\s()]+/g) ?? []
  let position = 0

  const readTerm = (): boolean => {
    const token = tokens[position]
    position += 1
    if (token === "(") {
      if (!readExpression() || tokens[position] !== ")") return false
      position += 1
      return true
    }
    if (!token || !SPDX_IDENTIFIERS.has(token.replace(/\+$/, ""))) return false
    if (tokens[position] === "WITH") {
      const exception = tokens[position + 1]
      position += 2
      return exception !== undefined && SPDX_EXCEPTIONS.has(exception)
    }
    return true
  }

  const readExpression = (): boolean => {
    if (!readTerm()) return false
    while (tokens[position] === "AND" || tokens[position] === "OR") {
      position += 1
      if (!readTerm()) return false
    }
    return true
  }

  return readExpression() && position === tokens.length
}

export function isCompoundLicense(expression: string): boolean {
  return /\s(OR|AND|WITH)\s/.test(expression)
}

export const LICENSE_CATEGORY_LABELS: Record<LicenseCategory, string> = {
  permissive: "Permissive",
  "weak-copyleft": "Weak copyleft",
  "strong-copyleft": "Strong copyleft",
  "network-copyleft": "Network copyleft",
  restricted: "Restricted use",
  unknown: "Unknown",
}
