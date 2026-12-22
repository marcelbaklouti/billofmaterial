import { TOOL_VERSION } from "@billofmaterial/sbom-core"

const LINK = "font-medium underline underline-offset-4"

export function SiteFooter() {
  return (
    <footer className="flex flex-wrap gap-x-8 gap-y-2 border-t border-ink/50 px-5 py-6 md:px-8">
      <p>
        Bill of Material {TOOL_VERSION}, by{" "}
        <a
          className={LINK}
          href="https://baklouti.de"
          target="_blank"
          rel="noreferrer"
        >
          Marcel Baklouti
        </a>
      </p>
      <a
        className={LINK}
        href="https://github.com/marcelbaklouti/billofmaterial"
        target="_blank"
        rel="noreferrer"
      >
        Source code
      </a>
      <a
        className={LINK}
        href="https://www.npmjs.com/package/@billofmaterial/cli"
        target="_blank"
        rel="noreferrer"
      >
        Command line tool
      </a>
    </footer>
  )
}
