#!/usr/bin/env node
import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"

import {
  generateSBOM,
  meetsRiskLevel,
  RISK_LEVELS,
  toCSV,
  toCycloneDX,
  toMarkdown,
  toSPDX,
  TOOL_NAME,
  TOOL_VERSION,
  type AnalysisEvent,
  type RiskLevel,
} from "@billofmaterial/sbom-core"
import chalk from "chalk"
import { Command, InvalidArgumentError, Option } from "commander"
import ora from "ora"

import { collectProjectFiles } from "./files.js"
import { renderReport, worstLevel } from "./output.js"

interface GenerateOptions {
  path: string
  output: string
  json?: boolean
  csv?: boolean
  dev: boolean
  bundleSize: boolean
  failOn?: RiskLevel
}

const FAILURE_LEVELS = RISK_LEVELS.filter((level) => level !== "none")
const EXIT_THRESHOLD_REACHED = 2

function parseLevel(value: string): RiskLevel {
  const level = FAILURE_LEVELS.find((candidate) => candidate === value)
  if (!level) {
    throw new InvalidArgumentError(`Use one of ${FAILURE_LEVELS.join(", ")}.`)
  }
  return level
}

function describeEvent(event: AnalysisEvent): string | null {
  switch (event.type) {
    case "stage":
      return event.message
    case "resolving":
      return `Resolving versions, ${event.resolved} packages found`
    case "component":
      return `Inspecting packages ${event.completed}/${event.total}`
    default:
      return null
  }
}

async function generate(options: GenerateOptions): Promise<void> {
  const spinner = ora("Reading project files").start()
  try {
    if (!options.bundleSize) {
      spinner.warn(
        "--no-bundle-size no longer has an effect and can be removed.",
      )
      spinner.start()
    }
    const projectPath = resolve(options.path)
    const files = await collectProjectFiles(projectPath)
    const report = await generateSBOM(files, {
      includeDevelopment: options.dev,
      maximumComponents: Number.POSITIVE_INFINITY,
      onEvent: (event) => {
        const text = describeEvent(event)
        if (text) spinner.text = text
      },
    })
    spinner.succeed(`Analysed ${report.summary.totalComponents} components`)
    console.log(renderReport(report))

    const outputPath = resolve(projectPath, options.output)
    const basePath = outputPath.replace(/\.md$/, "")
    const documents: Array<[string, string]> = [
      [outputPath, toMarkdown(report)],
      [
        `${basePath}-cyclonedx.json`,
        JSON.stringify(toCycloneDX(report), null, 2),
      ],
      [`${basePath}-spdx.json`, JSON.stringify(toSPDX(report), null, 2)],
    ]
    if (options.json) {
      documents.push([`${basePath}.json`, JSON.stringify(report, null, 2)])
    }
    if (options.csv) documents.push([`${basePath}.csv`, toCSV(report)])

    await mkdir(dirname(outputPath), { recursive: true })
    console.log(chalk.bold("\nWritten"))
    for (const [path, content] of documents) {
      await writeFile(path, content, "utf8")
      const digest = createHash("sha256").update(content).digest("hex")
      console.log(`  ${path}\n  ${chalk.dim(`sha256 ${digest}`)}`)
    }

    if (options.failOn) {
      const vulnerabilitySource = report.sources.find(
        (source) => source.name === "osv",
      )
      if (
        vulnerabilitySource?.state === "partial" ||
        vulnerabilitySource?.state === "unavailable"
      ) {
        throw new Error(
          "The vulnerability check is incomplete, so --fail-on cannot pass. Run the command again.",
        )
      }
      const worst = worstLevel(report)
      if (meetsRiskLevel(worst, options.failOn)) {
        console.error(
          chalk.red(
            `\nHighest risk is ${worst}, which reaches the --fail-on ${options.failOn} limit.`,
          ),
        )
        process.exitCode = EXIT_THRESHOLD_REACHED
      }
    }
  } catch (error) {
    spinner.fail(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}

await new Command()
  .name(TOOL_NAME)
  .description("Take a Node.js project apart and list every package inside it")
  .version(TOOL_VERSION)
  .addCommand(
    new Command("generate")
      .description("Write a Software Bill of Materials for a project")
      .option("-p, --path <path>", "project directory", process.cwd())
      .option(
        "-o, --output <file>",
        "Markdown file, other formats are written next to it",
        "SBOM.md",
      )
      .option("--json", "also write the full report as JSON")
      .option("--csv", "also write the parts list as CSV")
      .option("--no-dev", "leave out development dependencies")
      .option(
        "--fail-on <level>",
        `exit with code ${EXIT_THRESHOLD_REACHED} when a component reaches this risk (${FAILURE_LEVELS.join(", ")})`,
        parseLevel,
      )
      .addOption(new Option("--no-bundle-size").hideHelp())
      .action(generate),
  )
  .parseAsync()
