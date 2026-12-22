"use client"

import {
  reportFileName,
  toCSV,
  toCycloneDX,
  toMarkdown,
  toSPDX,
  type SBOMReport,
} from "@billofmaterial/sbom-core"
import { Button } from "@workspace/ui/components/button"
import { DownloadIcon } from "lucide-react"
import { useState } from "react"

interface ExportFormat {
  name: string
  purpose: string
  extension: string
  type: string
  create: (report: SBOMReport) => string
}

const FORMATS: ExportFormat[] = [
  {
    name: "CycloneDX 1.6",
    purpose:
      "For security tools such as Dependency-Track. Includes the vulnerabilities.",
    extension: "cdx.json",
    type: "application/vnd.cyclonedx+json",
    create: (report) => JSON.stringify(toCycloneDX(report), null, 2),
  },
  {
    name: "SPDX 2.3",
    purpose: "For customers and authorities that ask for ISO/IEC 5962.",
    extension: "spdx.json",
    type: "application/spdx+json",
    create: (report) => JSON.stringify(toSPDX(report), null, 2),
  },
  {
    name: "Markdown",
    purpose: "For your repository or a ticket. Readable without any tool.",
    extension: "md",
    type: "text/markdown",
    create: toMarkdown,
  },
  {
    name: "CSV",
    purpose: "For spreadsheets. One row for each package.",
    extension: "csv",
    type: "text/csv",
    create: toCSV,
  },
  {
    name: "Full report",
    purpose: "Everything on this page as JSON, for your own scripts.",
    extension: "report.json",
    type: "application/json",
    create: (report) => JSON.stringify(report, null, 2),
  },
]

async function checksum(content: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(content),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

export function ExportPanel({ report }: { report: SBOMReport }) {
  const [checksums, setChecksums] = useState<Record<string, string>>({})

  const download = async (format: ExportFormat) => {
    const content = format.create(report)
    const url = URL.createObjectURL(new Blob([content], { type: format.type }))
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = `${reportFileName(report)}.${format.extension}`
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    const digest = await checksum(content)
    setChecksums((current) => ({ ...current, [format.name]: digest }))
  }

  return (
    <ul className="border-t border-edge">
      {FORMATS.map((format) => (
        <li
          key={format.name}
          className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b py-4"
        >
          <div className="min-w-64 flex-1">
            <h3 className="text-xl">{format.name}</h3>
            <p className="text-graphite">{format.purpose}</p>
            {checksums[format.name] && (
              <p className="mt-1 text-sm">
                SHA-256{" "}
                <span className="font-mono text-xs break-all">
                  {checksums[format.name]}
                </span>
              </p>
            )}
          </div>
          <Button
            onClick={() => void download(format)}
            aria-label={`Download ${format.name}`}
          >
            <DownloadIcon /> Download
          </Button>
        </li>
      ))}
    </ul>
  )
}
