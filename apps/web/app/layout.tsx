import { Analytics } from "@vercel/analytics/next"
import type { Metadata, Viewport } from "next"
import { Barlow, Barlow_Condensed, Red_Hat_Mono } from "next/font/google"
import type { ReactNode } from "react"

import "@workspace/ui/globals.css"

import { Providers } from "@/components/providers"

const bodyFont = Barlow({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-body",
})

const condensedFont = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-condensed",
})

const codeFont = Red_Hat_Mono({
  subsets: ["latin"],
  variable: "--font-code",
})

const SITE_URL = "https://billofmaterial.dev"
const TITLE = "Bill of Material: take your software apart"
const DESCRIPTION =
  "Free SBOM generator for Node.js. Drop in a lockfile to see every package in an exploded 3D view, find vulnerabilities, and get the exact commands that fix them. Exports CycloneDX and SPDX."

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Bill of Material",
  keywords: [
    "SBOM generator",
    "software bill of materials",
    "npm vulnerabilities",
    "lockfile analysis",
    "CycloneDX",
    "SPDX",
    "software supply chain security",
    "license compliance",
    "pnpm",
    "yarn",
    "bun",
  ],
  authors: [{ name: "Marcel Baklouti", url: "https://baklouti.de" }],
  creator: "Marcel Baklouti",
  category: "technology",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: "Bill of Material",
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
  },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark light",
  themeColor: "#050505",
}

const structuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Bill of Material",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Any",
  url: SITE_URL,
  description: DESCRIPTION,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  author: {
    "@type": "Person",
    name: "Marcel Baklouti",
    url: "https://baklouti.de",
  },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${bodyFont.variable} ${condensedFont.variable} ${codeFont.variable}`}
    >
      <body className="font-sans antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  )
}
