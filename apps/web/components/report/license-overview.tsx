"use client"

import {
  LICENSE_CATEGORY_LABELS,
  type Component,
  type LicenseCategory,
} from "@billofmaterial/sbom-core"
import { useMemo } from "react"

import { formatCount } from "@/lib/format"

const CATEGORY_NOTES: Record<LicenseCategory, string> = {
  restricted:
    "Commercial use, modification or redistribution may be limited. Read the terms.",
  "network-copyleft":
    "Offering the software over a network can oblige you to publish your source.",
  "strong-copyleft":
    "Distributing the software can oblige you to publish your source.",
  unknown:
    "No license that this tool recognises. Without one, you have no right to use the code.",
  "weak-copyleft":
    "Changes to the package itself have to be shared. Your own code is not affected.",
  permissive: "Free to use. Keep the copyright notice.",
}

const CATEGORY_ORDER = Object.keys(CATEGORY_NOTES) as LicenseCategory[]
const PART_PREVIEW = 12

export function LicenseOverview({
  components,
  onSelect,
}: {
  components: Component[]
  onSelect: (id: string) => void
}) {
  const groups = useMemo(() => {
    const byExpression = new Map<
      string,
      { category: LicenseCategory; parts: Component[] }
    >()
    for (const component of components) {
      const expression = component.license.expression ?? "None declared"
      const group = byExpression.get(expression)
      if (group) group.parts.push(component)
      else {
        byExpression.set(expression, {
          category: component.license.category,
          parts: [component],
        })
      }
    }
    return CATEGORY_ORDER.flatMap((category) => {
      const licenses = [...byExpression]
        .filter(([, group]) => group.category === category)
        .sort(([, left], [, right]) => right.parts.length - left.parts.length)
      return licenses.length > 0 ? [{ category, licenses }] : []
    })
  }, [components])
  const largest = Math.max(
    ...groups.flatMap((group) =>
      group.licenses.map(([, { parts }]) => parts.length),
    ),
  )

  return (
    <div className="space-y-10">
      {groups.map(({ category, licenses }) => (
        <section
          key={category}
          className="grid grid-cols-1 gap-x-10 gap-y-3 lg:grid-cols-[18rem_minmax(0,1fr)]"
        >
          <div>
            <h3 className="text-2xl">{LICENSE_CATEGORY_LABELS[category]}</h3>
            <p className="mt-1 max-w-prose text-graphite">
              {CATEGORY_NOTES[category]}
            </p>
          </div>
          <ul className="border-t border-edge">
            {licenses.map(([expression, { parts }]) => (
              <li key={expression} className="border-b py-2.5">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(3rem,1fr)_auto] sm:grid-cols-[14rem_minmax(0,1fr)_auto] items-center gap-4">
                  <span className="font-medium break-words">{expression}</span>
                  <span aria-hidden="true" className="h-2">
                    <span
                      className="block h-full min-w-1 rounded-r-[4px] bg-graphite"
                      style={{ width: `${(parts.length / largest) * 100}%` }}
                    />
                  </span>
                  <span>{formatCount(parts.length, "package")}</span>
                </div>
                {category !== "permissive" && (
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {parts.slice(0, PART_PREVIEW).map((component) => (
                      <button
                        key={component.id}
                        type="button"
                        onClick={() => onSelect(component.id)}
                        className="cursor-pointer text-accent underline underline-offset-3"
                      >
                        {component.id}
                      </button>
                    ))}
                    {parts.length > PART_PREVIEW && (
                      <span className="text-graphite">
                        and {parts.length - PART_PREVIEW} more
                      </span>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
