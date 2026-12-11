import { useEffect, useMemo, useRef, useState } from "react"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { ChangedFile, ChangesInfo, FileDiffInfo } from "@/lib/agent"
import { cn } from "@/lib/utils"

const STATUS: Record<
  ChangedFile["status"],
  { letter: string; label: string; className: string }
> = {
  M: {
    letter: "M",
    label: "Modified",
    className: "text-amber-600 dark:text-amber-400",
  },
  A: {
    letter: "A",
    label: "Added",
    className: "text-green-600 dark:text-green-400",
  },
  D: {
    letter: "D",
    label: "Deleted",
    className: "text-red-600 dark:text-red-400",
  },
  "?": {
    letter: "N",
    label: "New file (not added to git yet)",
    className: "text-green-600 dark:text-green-400",
  },
  U: {
    letter: "!",
    label: "Conflict",
    className: "text-red-600 dark:text-red-400",
  },
}

interface DiffLine {
  kind: "add" | "del" | "ctx" | "gap" | "note"
  text: string
  /** Line number in the new file (also for unchanged lines). */
  no: number | null
  /** The first line of a block of changes. */
  start?: boolean
}

/** Parses the unified diff the server sends (from the first hunk on). */
function parseDiff(text: string): DiffLine[] {
  const lines: DiffLine[] = []
  let no = 0
  let hunks = 0
  for (const line of text.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) {
      no = Number(hunk[1])
      // Several hunks: the file is shown in parts (a large file), with a gap between them.
      if (hunks++ > 0) lines.push({ kind: "gap", text: "", no: null })
    } else if (line.startsWith("+"))
      lines.push({ kind: "add", text: line.slice(1), no: no++ })
    else if (line.startsWith("-"))
      lines.push({ kind: "del", text: line.slice(1), no: null })
    else if (line.startsWith(" "))
      lines.push({ kind: "ctx", text: line.slice(1), no: no++ })
    else if (line.startsWith("\\"))
      lines.push({ kind: "note", text: line.slice(2), no: null })
  }
  // Where each block of added or removed lines starts.
  let inBlock = false
  for (const line of lines) {
    const changed = line.kind === "add" || line.kind === "del"
    if (changed && !inBlock) line.start = true
    inBlock = changed
  }
  return lines
}

const ROW: Record<DiffLine["kind"], string> = {
  add: "bg-green-500/15",
  del: "bg-red-500/15",
  ctx: "",
  gap: "bg-muted/60",
  note: "text-muted-foreground italic",
}
const MARK: Record<DiffLine["kind"], string> = {
  add: "+",
  del: "−",
  ctx: " ",
  gap: "",
  note: "",
}

function DiffView({ lines }: { lines: DiffLine[] }) {
  return (
    <div className="min-w-max py-1 font-mono text-xs leading-5">
      {lines.map((line, index) => {
        if (line.kind === "gap") {
          return (
            <div
              key={index}
              className={cn("px-3 text-center text-muted-foreground", ROW.gap)}
            >
              ⋯
            </div>
          )
        }
        return (
          <div
            key={index}
            data-change={line.start ? "" : undefined}
            className={cn("flex", ROW[line.kind])}
          >
            <span className="w-12 shrink-0 pr-2 text-right text-muted-foreground/70 select-none">
              {line.no ?? ""}
            </span>
            <span className="w-4 shrink-0 text-muted-foreground select-none">
              {MARK[line.kind]}
            </span>
            <span className="pr-4 whitespace-pre">{line.text || " "}</span>
          </div>
        )
      })}
    </div>
  )
}

function FileRow({
  file,
  selected,
  touchedAt,
  onSelect,
}: {
  file: ChangedFile
  selected: boolean
  /** When the file last changed in front of the user; the row flashes then. */
  touchedAt: number | undefined
  onSelect: () => void
}) {
  const status = STATUS[file.status]
  const slash = file.path.lastIndexOf("/")
  const name = file.path.slice(slash + 1)
  const dir = slash < 0 ? "" : file.path.slice(0, slash)
  return (
    <li>
      <button
        // A new key restarts the flash each time the file changes again.
        key={touchedAt}
        type="button"
        title={`${status.label}: ${file.path}`}
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
          selected && "bg-muted",
          touchedAt !== undefined && "change-flash"
        )}
      >
        <span
          className={cn(
            "w-3 shrink-0 text-center font-mono text-xs font-medium",
            status.className
          )}
        >
          {status.letter}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className={cn(selected && "font-medium")}>{name}</span>
          {dir && (
            <span className="ml-2 text-xs text-muted-foreground">{dir}</span>
          )}
        </span>
        <span className="shrink-0 font-mono text-xs">
          {file.added === null ? (
            <span className="text-muted-foreground">binary</span>
          ) : (
            <>
              {file.added > 0 && (
                <span className="text-green-600 dark:text-green-400">
                  +{file.added}
                </span>
              )}
              {file.added > 0 && file.removed ? " " : ""}
              {file.removed ? (
                <span className="text-red-600 dark:text-red-400">
                  −{file.removed}
                </span>
              ) : null}
            </>
          )}
        </span>
      </button>
    </li>
  )
}

interface ChangesPanelProps {
  changes: ChangesInfo
  /** When each file last changed (ms), for the flash. */
  touched: Record<string, number>
  /** The diff last asked for (may be of another file than the selected one). */
  diff: FileDiffInfo | null
  onRequestDiff: (path: string) => void
  onClose: () => void
}

/**
 * The files that differ from the last commit, kept up to date while the agent works, and the
 * diff of the selected one with the whole file as context.
 */
export function ChangesPanel({
  changes,
  touched,
  diff,
  onRequestDiff,
  onClose,
}: ChangesPanelProps) {
  const [selected, setSelected] = useState<string | null>(null)
  const file =
    changes.files.find((f) => f.path === selected) ?? changes.files[0] ?? null
  const path = file?.path
  const signature = file
    ? `${file.status}:${file.added}:${file.removed}:${file.mtime}`
    : ""

  // The diff of the selected file, again each time the file changes.
  useEffect(() => {
    if (path) onRequestDiff(path)
  }, [path, signature, onRequestDiff])

  const shown = diff && diff.path === path ? diff : null
  const lines = useMemo(
    () => (shown && !shown.error ? parseDiff(shown.text) : []),
    [shown]
  )

  // The first change of a file comes into view when the file is opened (not on each update,
  // which would pull the view away from what is being read).
  const scroller = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string | null>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el || !shown || shown.error || scrolledFor.current === shown.path)
      return
    scrolledFor.current = shown.path
    const first = el.querySelector<HTMLElement>("[data-change]")
    el.scrollTop = first
      ? Math.max(0, first.offsetTop - el.clientHeight / 3)
      : 0
    el.scrollLeft = 0
  }, [shown, lines])

  return (
    <section
      aria-label="Changes"
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      <header className="flex items-center justify-between gap-2 border-b py-1 pr-1 pl-3">
        <h2 className="font-medium">
          Changes{" "}
          <span className="font-normal text-muted-foreground">
            {changes.files.length}
          </span>
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close changes"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>

      {changes.files.length === 0 ? (
        <p className="p-3 text-muted-foreground">
          No changes since the last commit. Files the agent changes show up here
          as it works.
        </p>
      ) : (
        <>
          <ul className="max-h-[35%] shrink-0 overflow-y-auto border-b p-1">
            {changes.files.map((f) => (
              <FileRow
                key={f.path}
                file={f}
                selected={f.path === path}
                touchedAt={touched[f.path]}
                onSelect={() => setSelected(f.path)}
              />
            ))}
            {changes.truncated && (
              <li className="px-2 py-1 text-xs text-muted-foreground">
                Only the first files are listed.
              </li>
            )}
          </ul>
          <div className="flex items-center justify-between gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
            <span className="min-w-0 truncate font-mono" title={path}>
              {path}
            </span>
            {shown?.partial && (
              <span className="shrink-0">Large file: parts only</span>
            )}
          </div>
          <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto">
            {!shown ? (
              <p className="p-3 text-muted-foreground">Loading…</p>
            ) : shown.error ? (
              <p role="alert" className="p-3 text-destructive">
                {shown.error}
              </p>
            ) : shown.binary ? (
              <p className="p-3 text-muted-foreground">Binary file.</p>
            ) : lines.length === 0 ? (
              <p className="p-3 text-muted-foreground">
                No lines to show (for example, an empty file).
              </p>
            ) : (
              <DiffView lines={lines} />
            )}
          </div>
        </>
      )}
    </section>
  )
}
