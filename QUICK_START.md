# Quick start

## Check a project

Run this in any folder with a `package.json`:

```bash
npx @billofmaterial/cli generate
```

It prints what to fix and writes `SBOM.md`, `SBOM-cyclonedx.json` and
`SBOM-spdx.json`.

## Run the web app locally

```bash
pnpm install
```

```bash
pnpm dev
```

Open <http://localhost:3000> and drop in a lockfile, or open the example.

All options are listed in the [README](./README.md).
