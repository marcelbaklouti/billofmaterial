import { readdir, readFile, stat } from "node:fs/promises"
import { join, relative, sep } from "node:path"

import {
  isIgnoredDirectory,
  isRelevantFile,
  type SourceFile,
} from "@billofmaterial/sbom-core"

const MAXIMUM_DEPTH = 6

export async function collectProjectFiles(root: string): Promise<SourceFile[]> {
  const information = await stat(root).catch(() => null)
  if (!information?.isDirectory()) {
    throw new Error(`${root} is not a directory.`)
  }
  const files: SourceFile[] = []

  const visit = async (directory: string, depth: number): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(directory, entry.name)
        if (entry.isDirectory()) {
          if (depth < MAXIMUM_DEPTH && !isIgnoredDirectory(entry.name)) {
            await visit(path, depth + 1)
          }
          return
        }
        const projectPath = relative(root, path).split(sep).join("/")
        if (entry.isFile() && isRelevantFile(projectPath)) {
          files.push({
            path: projectPath,
            content: await readFile(path, "utf8"),
          })
        }
      }),
    )
  }

  await visit(root, 0)
  return files
    .filter((file) => depthOf(file) === 0 || file.path.endsWith("package.json"))
    .sort((left, right) => (left.path < right.path ? -1 : 1))
}

function depthOf(file: SourceFile): number {
  return file.path.split("/").length - 1
}
