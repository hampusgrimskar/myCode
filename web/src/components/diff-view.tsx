import { cn } from "@/lib/utils"

export interface DiffLine {
  kind: "add" | "del" | "ctx" | "gap" | "note"
  text: string
  /** Line number in the new file (also for unchanged lines). */
  no: number | null
  /** The first line of a block of changes. */
  start?: boolean
}

/** Parses the unified diff the server sends (from the first hunk on). */
export function parseDiff(text: string): DiffLine[] {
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

export function DiffView({ lines }: { lines: DiffLine[] }) {
  return (
    <div className="min-w-max py-1 font-mono text-xs leading-5">
      {lines.map((line, index) => {
        if (line.kind === "gap") {
          return (
            <div
              key={index}
              className={cn("px-3 text-center text-muted-foreground", ROW.gap)}
            >
              ⋯{line.text && ` ${line.text}`}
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

/**
 * Only the lines within `context` lines of a change; the rest becomes a gap row that says how
 * many lines it hides.
 */
export function withContext(lines: DiffLine[], context: number): DiffLine[] {
  const keep = lines.map(() => false)
  lines.forEach((line, index) => {
    if (line.kind !== "add" && line.kind !== "del") return
    for (
      let i = Math.max(0, index - context);
      i <= Math.min(lines.length - 1, index + context);
      i++
    ) {
      keep[i] = true
    }
  })
  const out: DiffLine[] = []
  let hidden = 0
  const flush = () => {
    if (hidden > 0)
      out.push({
        kind: "gap",
        text: `${hidden} unchanged line${hidden === 1 ? "" : "s"}`,
        no: null,
      })
    hidden = 0
  }
  lines.forEach((line, index) => {
    if (keep[index] || line.kind === "note") {
      flush()
      out.push(line)
    } else hidden++
  })
  flush()
  return out
}
