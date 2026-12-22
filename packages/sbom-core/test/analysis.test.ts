import { Ajv } from "ajv"
import addFormatsModule from "ajv-formats"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  generateSBOM,
  toCSV,
  toCycloneDX,
  toMarkdown,
  toSPDX,
  type AnalysisEvent,
} from "../src/index.js"
import {
  createFakeFetch,
  manifest,
  readSchema,
  type FakeNetwork,
} from "./helpers.js"

const addFormats = addFormatsModule.default
const CRITICAL_VECTOR = "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"

let suffixCounter = 0

function uniqueNetwork(build: (suffix: string) => FakeNetwork): {
  suffix: string
  network: FakeNetwork
} {
  suffixCounter += 1
  const suffix = `case${suffixCounter}`
  const network = build(suffix)
  vi.stubGlobal("fetch", createFakeFetch(network))
  return { suffix, network }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

function shopNetwork(suffix: string): FakeNetwork {
  return {
    packages: {
      [`server-${suffix}`]: {
        "1.0.0": { dependencies: { [`parser-${suffix}`]: "~1.0.0" } },
        "1.2.0": { dependencies: { [`parser-${suffix}`]: "~1.1.0" } },
        "2.0.0": { dependencies: { [`parser-${suffix}`]: "^1.1.0" } },
      },
      [`parser-${suffix}`]: { "1.0.0": {}, "1.1.0": {} },
      [`pinned-${suffix}`]: {
        "1.0.0": { dependencies: { [`@scope/leaf-${suffix}`]: "1.0.0" } },
      },
      [`@scope/leaf-${suffix}`]: { "1.0.0": {}, "1.0.1": {}, "1.0.2": {} },
      [`viral-${suffix}`]: {
        "1.0.0": {
          license: "AGPL-3.0-only",
          scripts: { postinstall: "node x" },
        },
      },
      [`old-${suffix}`]: { "1.0.0": { deprecated: "Use =new= | instead" } },
    },
    advisories: [
      {
        id: `GHSA-parser-${suffix}`,
        name: `parser-${suffix}`,
        introduced: "0",
        fixed: "1.1.0",
        severity: "CRITICAL",
        vector: CRITICAL_VECTOR,
        aliases: ["CVE-2020-0001"],
      },
      {
        id: `GHSA-leaf-${suffix}`,
        name: `@scope/leaf-${suffix}`,
        introduced: "0",
        fixed: "1.0.1",
        severity: "HIGH",
      },
      {
        id: `GHSA-leaf-again-${suffix}`,
        name: `@scope/leaf-${suffix}`,
        introduced: "1.0.1",
        fixed: "1.0.2",
        severity: "LOW",
      },
    ],
  }
}

function shopManifest(suffix: string) {
  return manifest("package.json", {
    name: "shop",
    version: "1.0.0",
    dependencies: {
      [`server-${suffix}`]: "1.0.0",
      [`pinned-${suffix}`]: "^1.0.0",
      [`viral-${suffix}`]: "^1.0.0",
    },
    devDependencies: { [`old-${suffix}`]: "^1.0.0" },
  })
}

describe("analysis", () => {
  it("resolves, scores and explains every component", async () => {
    const { suffix } = uniqueNetwork(shopNetwork)
    const events: AnalysisEvent[] = []
    const report = await generateSBOM([shopManifest(suffix)], {
      onEvent: (event) => events.push(event),
    })
    const component = (name: string) =>
      report.components.find((entry) => entry.name === `${name}-${suffix}`)!

    expect(report.summary.totalComponents).toBe(6)
    expect(report.summary.vulnerabilities).toMatchObject({
      total: 2,
      critical: 1,
      high: 1,
    })
    expect(component("parser").risk.level).toBe("critical")
    expect(component("parser").vulnerabilities[0]).toMatchObject({
      cvssScore: 9.8,
      fixedIn: "1.1.0",
    })
    expect(component("server").risk.level).toBe("low")
    expect(component("viral").license.category).toBe("network-copyleft")
    expect(component("viral").hasInstallScript).toBe(true)
    expect(component("old").scope).toBe("development")
    expect(report.components.map((entry) => entry.itemNumber)).toEqual([
      1, 2, 3, 4, 5, 6,
    ])
    expect(events.filter((event) => event.type === "component")).toHaveLength(6)
    expect(events.at(-1)?.type).toBe("complete")
  })

  it("prefers upgrading the parent and falls back to verified overrides", async () => {
    const { suffix } = uniqueNetwork(shopNetwork)
    const { remediation } = await generateSBOM([shopManifest(suffix)])
    const step = (name: string) =>
      remediation.steps.find((entry) => entry.name === `${name}-${suffix}`)!

    expect(step("server")).toMatchObject({
      action: "upgrade",
      toVersion: "1.2.0",
      change: "minor",
      level: "critical",
      covers: [`parser-${suffix}@1.0.0`],
    })
    expect(step("parser")).toMatchObject({
      action: "covered",
      coveredBy: [`server-${suffix}@1.0.0`],
    })
    expect(step("@scope/leaf")).toMatchObject({
      action: "override",
      toVersion: "1.0.2",
      verified: true,
    })
    expect(step("old").action).toBe("replace")
    expect(remediation.commands).toEqual([`npm install server-${suffix}@1.2.0`])
    expect(JSON.parse(remediation.overrides!.snippet)).toEqual({
      overrides: { [`@scope/leaf-${suffix}@1.0.0`]: "1.0.2" },
    })
  })

  it("upgrades a deprecated version when a newer one is supported", async () => {
    const { suffix } = uniqueNetwork((name) => ({
      packages: {
        [`tool-${name}`]: { "1.0.0": { deprecated: "Use 2.x" }, "2.0.0": {} },
      },
    }))
    const { remediation } = await generateSBOM([
      manifest("package.json", {
        dependencies: { [`tool-${suffix}`]: "1.0.0" },
      }),
    ])
    expect(remediation.steps[0]).toMatchObject({
      action: "upgrade",
      toVersion: "2.0.0",
      verified: true,
    })
  })

  it("never reports a clean result when the vulnerability database is down", async () => {
    const { suffix } = uniqueNetwork((name) => ({
      ...shopNetwork(name),
      offline: ["api.osv.dev"],
    }))
    const report = await generateSBOM([shopManifest(suffix)])
    expect(report.sources.find((source) => source.name === "osv")?.state).toBe(
      "unavailable",
    )
    expect(
      report.evidence.find((check) => check.id === "vulnerabilities")?.status,
    ).toBe("fail")
  })

  it("declares packages it cannot find as known unknowns", async () => {
    const { suffix } = uniqueNetwork(shopNetwork)
    const report = await generateSBOM([
      manifest("package.json", {
        dependencies: {
          [`parser-${suffix}`]: "1.1.0",
          [`@corp/secret-${suffix}`]: "^1.0.0",
          forked: "github:some/forked",
        },
      }),
    ])
    expect(report.knownUnknowns.map((entry) => entry.category).sort()).toEqual([
      "not-found",
      "unsupported",
    ])
  })

  it("flags malware as critical and never suggests an upgrade", async () => {
    const { suffix } = uniqueNetwork((name) => ({
      packages: { [`evil-${name}`]: { "1.0.0": {}, "1.0.1": {} } },
      advisories: [
        {
          id: `MAL-2026-${name}`,
          name: `evil-${name}`,
          introduced: "0",
          fixed: "1.0.1",
        },
      ],
    }))
    const report = await generateSBOM([
      manifest("package.json", {
        dependencies: { [`evil-${suffix}`]: "1.0.0" },
      }),
    ])
    expect(report.components[0]!.risk).toMatchObject({
      level: "critical",
      score: 100,
    })
    expect(report.remediation.steps[0]).toMatchObject({
      action: "remove",
      toVersion: null,
    })
    expect(report.remediation.commands).toEqual([])
  })

  it("leaves out development dependencies on request", async () => {
    const { suffix } = uniqueNetwork(shopNetwork)
    const report = await generateSBOM([shopManifest(suffix)], {
      includeDevelopment: false,
    })
    expect(report.summary.developmentComponents).toBe(0)
    expect(report.summary.totalComponents).toBe(5)
  })

  it("stops when it is cancelled", async () => {
    const { suffix } = uniqueNetwork(shopNetwork)
    const controller = new AbortController()
    controller.abort(new Error("cancelled"))
    await expect(
      generateSBOM([shopManifest(suffix)], { signal: controller.signal }),
    ).rejects.toThrow("cancelled")
  })

  it("refuses projects above the component limit", async () => {
    const { suffix } = uniqueNetwork(shopNetwork)
    await expect(
      generateSBOM([shopManifest(suffix)], { maximumComponents: 2 }),
    ).rejects.toMatchObject({ code: "too-many-components" })
  })
})

describe("exports", () => {
  async function createReport() {
    const { suffix } = uniqueNetwork(shopNetwork)
    return { suffix, report: await generateSBOM([shopManifest(suffix)]) }
  }

  it("writes CycloneDX that passes the official 1.6 schema", async () => {
    const { report } = await createReport()
    const ajv = new Ajv({ strict: false, allErrors: true })
    addFormats(ajv)
    ajv.addFormat("iri-reference", true)
    ajv.addFormat("idn-email", true)
    ajv.addSchema(readSchema("spdx.schema.json"))
    ajv.addSchema(readSchema("jsf-0.82.schema.json"))
    const validate = ajv.compile(readSchema("bom-1.6.schema.json"))
    const document = JSON.parse(JSON.stringify(toCycloneDX(report))) as {
      components: Array<{ purl?: string }>
    }
    validate(document)
    expect(validate.errors).toBeNull()
    expect(
      document.components.some((entry) =>
        entry.purl?.startsWith("pkg:npm/%40scope/leaf"),
      ),
    ).toBe(true)
  })

  it("writes SPDX that passes the official 2.3 schema", async () => {
    const { report } = await createReport()
    const ajv = new Ajv({ strict: false, allErrors: true })
    const schema = readSchema("spdx-2.3.schema.json") as Record<string, unknown>
    delete schema.$schema
    const validate = ajv.compile(schema)
    const document = JSON.parse(JSON.stringify(toSPDX(report))) as {
      packages: Array<{ SPDXID: string }>
    }
    validate(document)
    expect(validate.errors).toBeNull()
    const identifiers = document.packages.map((entry) => entry.SPDXID)
    expect(new Set(identifiers).size).toBe(identifiers.length)
  })

  it("guards spreadsheet cells against formulas", async () => {
    const { suffix, report } = await createReport()
    const csv = toCSV(report)
    expect(csv.split("\r\n")).toHaveLength(7)
    expect(csv).toContain(`'@scope/leaf-${suffix}`)
  })

  it("escapes untrusted text in Markdown", async () => {
    const { report } = await createReport()
    report.components[0]!.name = "<img src=x>|`"
    const markdown = toMarkdown(report)
    expect(markdown).not.toContain("<img")
    expect(markdown).toContain("&lt;img src=x&gt;\\|\\`")
  })
})
