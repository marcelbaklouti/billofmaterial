"use client"

import type { SourceFile } from "@billofmaterial/sbom-core"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { ClipboardPasteIcon, FileIcon, FolderIcon } from "lucide-react"
import { useEffect, useId, useRef, useState, type FormEvent } from "react"

import {
  describeRepository,
  fetchRepository,
  parseRepository,
} from "@/lib/github"
import {
  identifyPastedText,
  IntakeError,
  readDrop,
  readFileList,
} from "@/lib/intake"
import type { SourceLoader } from "@/lib/use-analysis"

interface IntakePanelProps {
  error: string | null
  exampleReady: boolean
  onStart: (load: SourceLoader, label: string, repository?: string) => void
  onExample: () => void
}

export function IntakePanel({
  error,
  exampleReady,
  onStart,
  onExample,
}: IntakePanelProps) {
  const [dragging, setDragging] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [pastedText, setPastedText] = useState("")
  const [repositoryText, setRepositoryText] = useState("")
  const [inputError, setInputError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const repositoryId = useId()
  const pasteId = useId()
  const errorId = useId()
  const message = inputError ?? error

  useEffect(() => {
    const isFormField = (target: EventTarget | null) =>
      target instanceof HTMLElement && target.matches("input, textarea")
    const handlePaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain")
      if (!text || isFormField(event.target)) return
      try {
        const file = identifyPastedText(text)
        onStart(async () => [file], file.path)
      } catch (failure) {
        if (failure instanceof IntakeError) setInputError(failure.message)
      }
    }
    const handleDragOver = (event: DragEvent) => {
      event.preventDefault()
      setDragging(true)
    }
    const handleDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false)
    }
    const handleDrop = (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      setInputError(null)
      if (!event.dataTransfer) return
      const files = readDrop(event.dataTransfer)
      files.catch(() => undefined)
      onStart(() => files, "your project")
    }
    window.addEventListener("paste", handlePaste)
    window.addEventListener("dragover", handleDragOver)
    window.addEventListener("dragleave", handleDragLeave)
    window.addEventListener("drop", handleDrop)
    return () => {
      window.removeEventListener("paste", handlePaste)
      window.removeEventListener("dragover", handleDragOver)
      window.removeEventListener("dragleave", handleDragLeave)
      window.removeEventListener("drop", handleDrop)
    }
  }, [onStart])

  const startFromInput = (input: HTMLInputElement) => {
    if (!input.files || input.files.length === 0) return
    const files: Promise<SourceFile[]> = readFileList(input.files)
    files.catch(() => undefined)
    input.value = ""
    setInputError(null)
    onStart(() => files, "your project")
  }

  const submitRepository = (event: FormEvent) => {
    event.preventDefault()
    const repository = parseRepository(repositoryText)
    if (!repository) {
      setInputError(
        "Enter a public GitHub repository, for example expressjs/express.",
      )
      return
    }
    setInputError(null)
    const label = describeRepository(repository)
    onStart((signal) => fetchRepository(repository, signal), label, label)
  }

  const submitPaste = (event: FormEvent) => {
    event.preventDefault()
    try {
      const file = identifyPastedText(pastedText)
      setInputError(null)
      onStart(async () => [file], file.path)
    } catch (failure) {
      setInputError(
        failure instanceof Error ? failure.message : String(failure),
      )
    }
  }

  return (
    <div className="w-full max-w-[30rem]">
      <div
        className={cn(
          "rounded-[3px] border-[1.5px] border-dashed border-ink/55 bg-sheet/85 p-5 transition-colors",
          dragging && "border-solid border-accent bg-accent/12",
        )}
      >
        <p className="font-display text-2xl leading-tight font-semibold">
          {dragging
            ? "Let go to take it apart"
            : "Drop a lockfile or your project folder"}
        </p>
        <p className="mt-1 text-graphite">
          package-lock.json, pnpm-lock.yaml, yarn.lock, bun.lock or just
          package.json
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => fileInput.current?.click()}>
            <FileIcon /> Choose files
          </Button>
          <Button onClick={() => folderInput.current?.click()}>
            <FolderIcon /> Choose folder
          </Button>
          <Button
            variant="quiet"
            aria-expanded={pasting}
            onClick={() => setPasting((current) => !current)}
          >
            <ClipboardPasteIcon /> Paste
          </Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".json,.yaml,.yml,.lock"
          aria-label="Choose files"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => startFromInput(event.currentTarget)}
        />
        <input
          ref={(element) => {
            folderInput.current = element
            element?.setAttribute("webkitdirectory", "")
          }}
          type="file"
          multiple
          aria-label="Choose folder"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => startFromInput(event.currentTarget)}
        />
        {pasting && (
          <form onSubmit={submitPaste} className="mt-4">
            <label htmlFor={pasteId} className="font-medium">
              Contents of package.json or a lockfile
            </label>
            <textarea
              id={pasteId}
              autoFocus
              rows={6}
              spellCheck={false}
              value={pastedText}
              onChange={(event) => setPastedText(event.target.value)}
              className="mt-1 block w-full resize-y rounded-[3px] border border-ink/45 bg-film/60 p-2 font-mono text-sm"
            />
            <Button
              type="submit"
              variant="primary"
              className="mt-2"
              disabled={!pastedText.trim()}
            >
              Take it apart
            </Button>
          </form>
        )}
      </div>

      <form onSubmit={submitRepository} className="mt-4">
        <label htmlFor={repositoryId} className="font-medium">
          Or open a public GitHub repository
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id={repositoryId}
            value={repositoryText}
            onChange={(event) => setRepositoryText(event.target.value)}
            placeholder="expressjs/express"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? errorId : undefined}
            className="h-11 min-w-0 flex-1 rounded-[3px] border border-ink/45 bg-sheet px-3 placeholder:text-graphite/80"
          />
          <Button type="submit" variant="primary">
            Take it apart
          </Button>
        </div>
      </form>

      {message && (
        <p
          id={errorId}
          role="alert"
          className="mt-3 border-l-3 border-heat-critical bg-sheet py-2 pr-3 pl-3"
        >
          {message}
        </p>
      )}

      <p className="mt-4 text-graphite">
        No project at hand?{" "}
        <button
          type="button"
          onClick={onExample}
          disabled={!exampleReady}
          className="cursor-pointer font-medium text-accent underline underline-offset-4 disabled:opacity-60"
        >
          Open the example on this page
        </button>
      </p>
    </div>
  )
}
