"use client"

import {
  compareRisk,
  formatBytes,
  RISK_LEVELS,
  type Component,
  type RiskLevel,
} from "@billofmaterial/sbom-core"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import { useDeferredValue, useId, useMemo, useState } from "react"

import { formatCount } from "@/lib/format"

import { RISK_LABELS, RiskMark } from "../risk-mark"

type SortKey = "item" | "name" | "used" | "license" | "size" | "risk"

interface SortState {
  key: SortKey
  descending: boolean
}

const PAGE_SIZE = 100

const COLUMNS: Array<{
  key: SortKey
  label: string
  numeric?: boolean
  className?: string
}> = [
  { key: "item", label: "Item", numeric: true },
  { key: "name", label: "Package" },
  { key: "risk", label: "Risk" },
  {
    key: "used",
    label: "Used by",
    numeric: true,
    className: "hidden sm:table-cell",
  },
  { key: "license", label: "License", className: "hidden md:table-cell" },
  {
    key: "size",
    label: "Size",
    numeric: true,
    className: "hidden sm:table-cell",
  },
]

const COMPARATORS: Record<
  SortKey,
  (left: Component, right: Component) => number
> = {
  item: (left, right) => left.itemNumber - right.itemNumber,
  name: (left, right) => left.name.localeCompare(right.name),
  used: (left, right) => left.dependents.length - right.dependents.length,
  license: (left, right) =>
    (left.license.expression ?? "").localeCompare(
      right.license.expression ?? "",
    ),
  size: (left, right) => (left.installSize ?? -1) - (right.installSize ?? -1),
  risk: (left, right) =>
    compareRisk(right.risk.level, left.risk.level) ||
    left.risk.score - right.risk.score,
}

type ScopeFilter = "all" | "direct" | "production" | "development"

export function PartsList({
  components,
  selection,
  onSelect,
}: {
  components: Component[]
  selection: string | null
  onSelect: (id: string) => void
}) {
  const [query, setQuery] = useState("")
  const [risk, setRisk] = useState<RiskLevel | "all">("all")
  const [scope, setScope] = useState<ScopeFilter>("all")
  const [sort, setSort] = useState<SortState>({
    key: "item",
    descending: false,
  })
  const [limit, setLimit] = useState(PAGE_SIZE)
  const deferredQuery = useDeferredValue(query)
  const searchId = useId()
  const riskId = useId()
  const scopeId = useId()

  const rows = useMemo(() => {
    const term = deferredQuery.trim().toLowerCase()
    const compare = COMPARATORS[sort.key]
    return components
      .filter(
        (component) =>
          (term === "" ||
            component.id.toLowerCase().includes(term) ||
            component.vulnerabilities.some((entry) =>
              [entry.id, ...entry.aliases].some((id) =>
                id.toLowerCase().includes(term),
              ),
            )) &&
          (risk === "all" || component.risk.level === risk) &&
          (scope === "all" ||
            (scope === "direct"
              ? component.direct
              : component.scope === scope)),
      )
      .sort(
        (left, right) =>
          (sort.descending ? -1 : 1) * compare(left, right) ||
          left.itemNumber - right.itemNumber,
      )
  }, [components, deferredQuery, risk, scope, sort])

  const changeSort = (key: SortKey) =>
    setSort((current) => ({
      key,
      descending:
        current.key === key
          ? !current.descending
          : key === "risk" || key === "size" || key === "used",
    }))

  const fieldClass =
    "mt-1 block h-11 rounded-[3px] border border-ink/45 bg-sheet px-3"
  return (
    <div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-60 flex-1">
          <label htmlFor={searchId} className="font-medium">
            Find a package
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE_SIZE)
            }}
            placeholder="Name, version or CVE"
            className={cn(fieldClass, "w-full placeholder:text-graphite/80")}
          />
        </div>
        <div>
          <label htmlFor={riskId} className="font-medium">
            Risk
          </label>
          <select
            id={riskId}
            value={risk}
            onChange={(event) =>
              setRisk(event.target.value as RiskLevel | "all")
            }
            className={fieldClass}
          >
            <option value="all">Any</option>
            {RISK_LEVELS.map((level) => (
              <option key={level} value={level}>
                {RISK_LABELS[level]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={scopeId} className="font-medium">
            Show
          </label>
          <select
            id={scopeId}
            value={scope}
            onChange={(event) => setScope(event.target.value as ScopeFilter)}
            className={fieldClass}
          >
            <option value="all">Everything</option>
            <option value="direct">Direct dependencies</option>
            <option value="production">Production</option>
            <option value="development">Development only</option>
          </select>
        </div>
      </div>

      <p role="status" className="mt-4 mb-2 text-graphite">
        {rows.length === components.length
          ? formatCount(rows.length, "package")
          : `${rows.length.toLocaleString("en-US")} of ${formatCount(components.length, "package")}`}
      </p>

      {rows.length > 0 && (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-y border-ink">
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    sort.key === column.key
                      ? sort.descending
                        ? "descending"
                        : "ascending"
                      : undefined
                  }
                  className={cn("p-0 font-medium", column.className)}
                >
                  <button
                    type="button"
                    onClick={() => changeSort(column.key)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-1 px-2 py-2 [&_svg]:size-3.5",
                      column.numeric && "justify-end",
                    )}
                  >
                    {column.label}
                    {sort.key === column.key &&
                      (sort.descending ? <ArrowDownIcon /> : <ArrowUpIcon />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((component) => (
              <tr
                key={component.id}
                className={cn(
                  "border-b hover:bg-ink/5",
                  component.id === selection &&
                    "bg-accent/12 hover:bg-accent/16",
                )}
              >
                <td className="w-14 px-2 py-2 text-right align-top text-graphite">
                  {component.itemNumber}
                </td>
                <td className="px-2 py-2 align-top">
                  <button
                    type="button"
                    onClick={() => onSelect(component.id)}
                    className="cursor-pointer text-left font-medium break-all underline decoration-rule underline-offset-4 hover:decoration-accent"
                  >
                    {component.name}
                  </button>{" "}
                  <span className="text-graphite">{component.version}</span>
                </td>
                <td className="px-2 py-2 align-top">
                  <RiskMark level={component.risk.level} />
                </td>
                <td className="hidden px-2 py-2 text-right align-top sm:table-cell">
                  {component.dependents.length}
                </td>
                <td className="hidden max-w-56 px-2 py-2 align-top break-words md:table-cell">
                  {component.license.expression ?? "None declared"}
                </td>
                <td className="hidden px-2 py-2 text-right align-top whitespace-nowrap sm:table-cell">
                  {component.installSize === null
                    ? ""
                    : formatBytes(component.installSize)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length === 0 && (
        <p className="border-y border-ink py-6">
          No package matches these filters. Clear the search or set both menus
          back to show everything.
        </p>
      )}
      {rows.length > limit && (
        <Button className="mt-4" onClick={() => setLimit(rows.length)}>
          Show all {rows.length.toLocaleString("en-US")}
        </Button>
      )}
    </div>
  )
}
