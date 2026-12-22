import type { EvidenceCheck, SBOMReport } from "@billofmaterial/sbom-core"
import { CheckIcon, TriangleAlertIcon, XIcon } from "lucide-react"

const STATUS: Record<
  EvidenceCheck["status"],
  { label: string; icon: typeof CheckIcon }
> = {
  pass: { label: "In order", icon: CheckIcon },
  attention: { label: "Needs a look", icon: TriangleAlertIcon },
  fail: { label: "Not met", icon: XIcon },
}

export function EvidencePanel({ report }: { report: SBOMReport }) {
  return (
    <div>
      <p className="max-w-prose text-graphite">
        These checks collect evidence for the listed controls. They support an
        audit but do not replace one, and they are not a certification.
      </p>
      <ul className="mt-6 border-t border-edge">
        {report.evidence.map((check) => {
          const status = STATUS[check.status]
          const Icon = status.icon
          return (
            <li
              key={check.id}
              className="grid grid-cols-1 gap-x-10 gap-y-2 border-b py-4 md:grid-cols-[1fr_1fr] lg:grid-cols-[9rem_1fr_1fr]"
            >
              <p className="flex items-center gap-2 self-start font-medium md:col-span-2 lg:col-span-1 [&_svg]:size-4">
                <Icon aria-hidden="true" /> {status.label}
              </p>
              <div>
                <h3 className="text-xl">{check.title}</h3>
                <ul className="mt-1">
                  {check.findings.map((finding) => (
                    <li key={finding}>{finding}</li>
                  ))}
                </ul>
              </div>
              <ul className="text-graphite">
                {check.references.map((reference) => (
                  <li key={reference}>{reference}</li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
      {report.knownUnknowns.length > 0 && (
        <section className="mt-10">
          <h3 className="text-2xl">Known unknowns</h3>
          <p className="mt-1 max-w-prose text-graphite">
            These packages are part of the project, but could not be fully
            identified. The exports declare them as incomplete.
          </p>
          <ul className="mt-4 border-t border-edge">
            {report.knownUnknowns.map((entry) => (
              <li
                key={`${entry.name}@${entry.version}`}
                className="grid gap-x-10 border-b py-2.5 md:grid-cols-[1fr_1fr]"
              >
                <span className="font-medium break-all">
                  {entry.name}{" "}
                  <span className="font-normal text-graphite">
                    {entry.version}
                  </span>
                </span>
                <span>{entry.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
