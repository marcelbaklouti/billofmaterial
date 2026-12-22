# @billofmaterial/cli

Take a Node.js project apart: list every package inside it, find the risky ones
and get the exact commands that fix them.

```bash
npx @billofmaterial/cli generate
```

Reads `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`
and `bun.lock`, including workspaces. Writes Markdown, CycloneDX 1.6 and SPDX
2.3.

| Option                | Meaning                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `-p, --path <path>`   | Project directory, default is the current one                                 |
| `-o, --output <file>` | Markdown file, default `SBOM.md`. Other formats are written next to it        |
| `--json`              | Also write the full report as JSON                                            |
| `--csv`               | Also write the package list as CSV                                            |
| `--no-dev`            | Leave out development dependencies                                            |
| `--fail-on <level>`   | Exit with code 2 when a package reaches `low`, `medium`, `high` or `critical` |

Needs Node.js 22.12 or later. Web version: [billofmaterial.dev](https://billofmaterial.dev)
