import type { ReactNode } from "react"

import { HeatSwatch } from "./risk-mark"
import { ShapeLegend } from "./shape-legend"

const SOURCES: Array<[string, string]> = [
  ["OSV", "known vulnerabilities and malicious packages"],
  ["npm registry", "licenses, suppliers, hashes, install scripts, downloads"],
  ["deps.dev", "release dates and OpenSSF Scorecards"],
  ["FIRST EPSS", "how likely a vulnerability is to be exploited"],
  ["CISA KEV", "vulnerabilities that are being exploited right now"],
]

export function LandingDetails() {
  return (
    <div className="space-y-20 px-5 pt-14 pb-24 md:px-8">
      <section>
        <h2 className="text-4xl md:text-5xl">How to read the drawing</h2>
        <p className="mt-3 max-w-prose text-lg">
          Think of your project as a machine. Everything you installed sits on a
          shaft, and everything that came along with it is bolted on: one hole,
          one bolt, one package. Color shows how much attention a package needs.
        </p>
        <div className="mt-8">
          <ShapeLegend />
        </div>
        <p className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2">
          {(
            ["No risk found", "Low", "Medium", "High", "Critical"] as const
          ).map((label, step) => (
            <span key={label} className="flex items-center gap-2">
              <HeatSwatch step={step as 0 | 1 | 2 | 3 | 4} /> {label}
            </span>
          ))}
        </p>
      </section>

      <section className="grid grid-cols-1 gap-x-16 gap-y-12 lg:grid-cols-2">
        <Topic title="A fix list you can run">
          <p>
            Most scanners stop at the list of problems. This one tries the
            upgrades first: it resolves newer versions of each package, checks
            them against the vulnerability database and keeps the smallest
            change that works. You get the install command, and overrides only
            where no release brings the fix.
          </p>
        </Topic>
        <Topic title="Documents people ask you for">
          <p>
            Export CycloneDX 1.6, SPDX 2.3, CSV or Markdown. The audit view
            sorts the evidence by CISA minimum elements, the EU Cyber Resilience
            Act and ISO/IEC 27001 controls.
          </p>
        </Topic>
        <Topic title="Stop risky changes in your pipeline">
          <p>
            The same analysis runs on the command line. It exits with code 2
            when a package reaches the risk level you set.
          </p>
          <pre className="mt-3 overflow-x-auto rounded-[3px] border border-rule bg-sheet p-4 font-mono text-sm">
            <code>npx @billofmaterial/cli generate --fail-on high</code>
          </pre>
        </Topic>
        <Topic title="What leaves your computer">
          <p>
            Your files are read in the browser. The dependency list, meaning
            package names, versions and how they connect, goes to our server for
            the lookups below and is not stored. Packages from private
            registries are only looked up if you agree.
          </p>
          <dl className="mt-3 space-y-1">
            {SOURCES.map(([name, purpose]) => (
              <div key={name} className="flex flex-wrap gap-x-2">
                <dt className="font-medium">{name}:</dt>
                <dd className="text-graphite">{purpose}</dd>
              </div>
            ))}
          </dl>
        </Topic>
      </section>
    </div>
  )
}

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="max-w-prose">
      <h2 className="mb-3 text-3xl">{title}</h2>
      {children}
    </section>
  )
}
