import {
  isIgnoredDirectory,
  isRelevantFile,
  type SourceFile,
} from "@billofmaterial/sbom-core"

const MAXIMUM_FILE_SIZE = 40_000_000

export class IntakeError extends Error {}

async function readFile(file: File, path: string): Promise<SourceFile> {
  if (file.size > MAXIMUM_FILE_SIZE) {
    throw new IntakeError(`${path} is larger than 40 MB.`)
  }
  return { path, content: await file.text() }
}

export async function readFileList(list: FileList): Promise<SourceFile[]> {
  const entries = [...list].map((file) => ({
    file,
    path: file.webkitRelativePath || file.name,
  }))
  return requireFiles(
    await Promise.all(
      entries
        .filter(({ path }) => isRelevantFile(path))
        .map(({ file, path }) => readFile(file, path)),
    ),
  )
}

export async function readDrop(transfer: DataTransfer): Promise<SourceFile[]> {
  const entries = [...transfer.items].flatMap((item) => {
    const entry = item.kind === "file" ? item.webkitGetAsEntry() : null
    return entry ? [entry] : []
  })
  const text = entries.length === 0 ? transfer.getData("text/plain") : ""
  if (text) return [identifyPastedText(text)]
  const files: SourceFile[] = []
  for (const entry of entries) await visitEntry(entry, files)
  return requireFiles(files)
}

async function visitEntry(
  entry: FileSystemEntry,
  files: SourceFile[],
): Promise<void> {
  const path = entry.fullPath.replace(/^\//, "")
  if (entry.isFile) {
    if (!isRelevantFile(path)) return
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    )
    files.push(await readFile(file, path))
    return
  }
  if (isIgnoredDirectory(entry.name)) return
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    )
    if (batch.length === 0) return
    await Promise.all(batch.map((child) => visitEntry(child, files)))
  }
}

function requireFiles(files: SourceFile[]): SourceFile[] {
  if (files.length === 0) {
    throw new IntakeError(
      "No package.json or lockfile found in there. Add a package.json, package-lock.json, pnpm-lock.yaml, yarn.lock or bun.lock.",
    )
  }
  return files
}

export function identifyPastedText(text: string): SourceFile {
  const content = text.trim()
  if (content.startsWith("{")) {
    if (/"lockfileVersion"\s*:/.test(content)) {
      return {
        path: /"workspaces"\s*:\s*\{\s*""\s*:/.test(content)
          ? "bun.lock"
          : "package-lock.json",
        content,
      }
    }
    return { path: "package.json", content }
  }
  if (/^lockfileVersion:/m.test(content))
    return { path: "pnpm-lock.yaml", content }
  if (content.includes("yarn lockfile v1") || /^__metadata:/m.test(content)) {
    return { path: "yarn.lock", content }
  }
  throw new IntakeError(
    "That does not look like a package.json or a lockfile. Paste the complete file.",
  )
}
