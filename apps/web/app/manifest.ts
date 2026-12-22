import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bill of Material",
    short_name: "Bill of Material",
    description:
      "See every package inside a Node.js project, find the risky ones and fix them.",
    start_url: "/",
    display: "standalone",
    background_color: "#14303a",
    theme_color: "#14303a",
    lang: "en",
    categories: ["developer", "productivity", "utilities"],
    icons: [
      {
        src: "/android-chrome-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/android-chrome-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  }
}
