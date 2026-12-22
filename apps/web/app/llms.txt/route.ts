import { TOOL_VERSION } from "@billofmaterial/sbom-core"

const CONTENT = `# Bill of Material

> Free SBOM generator for Node.js projects. Reads a lockfile, lists every package, finds vulnerabilities and license problems, and works out the exact commands that fix them.

Version ${TOOL_VERSION}. Reads package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, yarn.lock and bun.lock. Exports CycloneDX 1.6, SPDX 2.3, CSV, Markdown and JSON.

## Use it

- [Web app](https://billofmaterial.dev): drop in a lockfile or open a public GitHub repository with https://billofmaterial.dev/?repo=owner/name
- [Command line tool](https://www.npmjs.com/package/@billofmaterial/cli): npx @billofmaterial/cli generate
- [Library](https://www.npmjs.com/package/@billofmaterial/sbom-core): @billofmaterial/sbom-core
- [Source code](https://github.com/marcelbaklouti/billofmaterial)

## Contact

- marcel+billofmaterial@baklouti.de
- https://baklouti.de/contact/
`

export const dynamic = "force-static"

export function GET(): Response {
  return new Response(CONTENT, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  })
}
