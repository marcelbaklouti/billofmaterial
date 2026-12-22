"use client"

import { Button } from "@workspace/ui/components/button"
import { MoonIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import type { ReactNode } from "react"

export function SiteHeader({
  onHome,
  children,
}: {
  onHome: () => void
  children?: ReactNode
}) {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <header className="relative z-20 flex h-16 items-center gap-3 px-5 md:px-8">
      <button
        type="button"
        onClick={onHome}
        className="cursor-pointer font-display text-2xl font-semibold tracking-tight"
      >
        Bill of Material
      </button>
      <div className="ml-auto flex items-center gap-2">
        {children}
        <Button
          variant="quiet"
          size="icon"
          aria-label="Switch between light and dark"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <SunIcon className="hidden dark:block" />
          <MoonIcon className="dark:hidden" />
        </Button>
      </div>
    </header>
  )
}
