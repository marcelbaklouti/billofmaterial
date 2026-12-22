import nextPlugin from "@next/eslint-plugin-next"
import { defineConfig } from "eslint/config"

import { config as reactConfig } from "./react-internal.js"

export const nextJsConfig = defineConfig([
  reactConfig,
  nextPlugin.configs["core-web-vitals"],
])
