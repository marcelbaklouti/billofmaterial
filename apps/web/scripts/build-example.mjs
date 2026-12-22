import { readFile, writeFile } from "node:fs/promises"

import { generateSBOM } from "@billofmaterial/sbom-core"

const source = new URL("../example/", import.meta.url)
const target = new URL("../public/example-report.json", import.meta.url)

const files = await Promise.all(
  ["package.json", "package-lock.json"].map(async (path) => ({
    path,
    content: await readFile(new URL(`${path}.fixture`, source), "utf8"),
  }))
)
const report = await generateSBOM(files)
const incomplete = report.sources.filter(
  (entry) => entry.state === "partial" || entry.state === "unavailable"
)
if (incomplete.length > 0) {
  throw new Error(
    `Incomplete data from ${incomplete.map((entry) => entry.name).join(", ")}. Run the script again.`
  )
}
await writeFile(target, JSON.stringify(report))
console.log(`Wrote ${report.summary.totalComponents} components to ${target.pathname}`)
