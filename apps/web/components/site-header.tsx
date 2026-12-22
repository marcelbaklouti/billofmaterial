"use client"

import { Button } from "@workspace/ui/components/button"
import { MoonIcon, SunIcon } from "lucide-react"
import { useTheme } from "next-themes"
import type { ReactNode } from "react"

import { LogoMark } from "./logo"

export function SiteHeader({
  onHome,
  children,
}: {
  onHome: () => void
  children?: ReactNode
}) {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-rule bg-film px-5 md:px-8">
      <button
        type="button"
        onClick={onHome}
        className="group/logo flex cursor-pointer items-center gap-2.5 font-display text-2xl font-semibold tracking-tight whitespace-nowrap"
      >
        <LogoMark className="h-8 w-10" />
        <span className="max-sm:sr-only">Bill of Material</span>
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
