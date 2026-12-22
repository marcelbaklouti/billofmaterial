<img src="./apps/web/public/logo.svg" alt="" width="96">

# Bill of Material

Take a Node.js project apart: see every package inside it, which ones are a
risk, and the exact commands that fix them.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

- **Web app:** [billofmaterial.dev](https://billofmaterial.dev)
- **Command line:** `npx @billofmaterial/cli generate`

## What it does

- **Lists everything.** Reads the full dependency graph, including transitive
  packages, from `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`,
  `yarn.lock` (classic and Berry) and `bun.lock`. Without a lockfile it resolves
  the versions a fresh install would get.
- **Shows it as a machine.** The web app draws the project as an exploded 3D
  view. Your project is the shaft, the packages from your `package.json` are gears,
  flanges, bearings and nuts on it, and every package they bring along is a bolt
  in its own hole. Color shows the risk.
- **Works out the fixes.** Simulates upgrades against the npm registry, checks
  the result against the vulnerability database and suggests the smallest change
  that works. Overrides are only used where no release brings the fix.
- **Exports documents.** CycloneDX 1.6, SPDX 2.3, CSV, Markdown and JSON.
- **Supports audits.** Collects evidence for the CISA minimum elements, the EU
  Cyber Resilience Act and ISO/IEC 27001:2022 controls. It is not a
  certification.

## Command line

```bash
npx @billofmaterial/cli generate
```

| Option                | Meaning                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `-p, --path <path>`   | Project directory, default is the current one                                 |
| `-o, --output <file>` | Markdown file, default `SBOM.md`. CycloneDX and SPDX are written next to it   |
| `--json`              | Also write the full report as JSON                                            |
| `--csv`               | Also write the package list as CSV                                            |
| `--no-dev`            | Leave out development dependencies                                            |
| `--fail-on <level>`   | Exit with code 2 when a package reaches `low`, `medium`, `high` or `critical` |

In a pipeline:

```bash
npx @billofmaterial/cli generate --no-dev --fail-on high
```

`--fail-on` never passes on incomplete data. If the vulnerability database does
not answer, the command exits with code 1.

## As a library

```ts
import { generateSBOM, toCycloneDX } from "@billofmaterial/sbom-core"

const report = await generateSBOM([
  { path: "package.json", content: manifest },
  { path: "pnpm-lock.yaml", content: lockfile },
])
const document = toCycloneDX(report)
```

## How risk is scored

Every package gets 0 to 100 points. The report shows each factor.

| Factor                            | Points                                    |
| --------------------------------- | ----------------------------------------- |
| Malicious package                 | 100                                       |
| Worst known vulnerability         | critical 70, high 50, moderate 25, low 10 |
| Further vulnerabilities           | 3 each, at most 12                        |
| Actively exploited (CISA)         | 25                                        |
| Exploit likelihood of 10% or more | 15                                        |
| Deprecated                        | 20                                        |
| License needs review              | 4 to 25, production only                  |
| Published less than 7 days ago    | 10                                        |
| Under 1,000 downloads a week      | 10                                        |
| No release in 2 years             | 5, or 8 after 5 years                     |
| Behind the latest major version   | 4 to 8, direct dependencies only          |
| Runs an install script            | 6                                         |
| OpenSSF Scorecard below 4         | 6, direct dependencies only               |

Levels: low from 1, medium from 20, high from 45, critical from 70.

## Where the data comes from

| Source                                                                   | Used for                                            |
| ------------------------------------------------------------------------ | --------------------------------------------------- |
| [OSV](https://osv.dev)                                                   | Vulnerabilities, malicious packages, fixed versions |
| [npm registry](https://registry.npmjs.org)                               | Licenses, suppliers, hashes, scripts, downloads     |
| [deps.dev](https://deps.dev)                                             | Release dates, OpenSSF Scorecards                   |
| [FIRST EPSS](https://www.first.org/epss/)                                | Likelihood of exploitation                          |
| [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | Vulnerabilities that are being exploited            |

The web app reads files in the browser and sends the dependency list to its own
server for these lookups. Nothing is stored. Packages from private registries
are only looked up after the visitor agrees.

## Development

Needs Node.js 22.12 or later and pnpm 12.

```bash
pnpm install
```

```bash
pnpm dev
```

| Command          | Purpose                            |
| ---------------- | ---------------------------------- |
| `pnpm build`     | Build all packages and the web app |
| `pnpm test`      | Run the tests                      |
| `pnpm lint`      | Run ESLint                         |
| `pnpm typecheck` | Check types                        |

| Path                 | Content                                               |
| -------------------- | ----------------------------------------------------- |
| `packages/sbom-core` | Lockfile parsers, analysis, fix planning, exporters   |
| `packages/cli`       | Command line tool, published as `@billofmaterial/cli` |
| `packages/ui`        | Design tokens and shared components                   |
| `apps/web`           | Next.js web app                                       |

The example on the start page is a snapshot. Refresh it with
`pnpm --filter web example`.

To deploy on Vercel, import the repository and set the root directory to
`apps/web`. Releases are described in
[.github/RELEASE_PROCESS.md](./.github/RELEASE_PROCESS.md).

## License

MIT
