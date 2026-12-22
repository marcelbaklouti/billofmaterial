import type { ReactNode } from "react"

import { LogoMark } from "./logo"

export function MessagePage({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <main className="grid min-h-svh place-items-center px-5 py-16">
      <div className="group/logo max-w-lg">
        <LogoMark className="h-28 w-36" />
        <h1 className="mt-8 text-6xl tracking-tight">{title}</h1>
        <p className="mt-4 mb-8 text-lg text-graphite">{description}</p>
        {children}
      </div>
    </main>
  )
}
