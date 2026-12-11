import { useMemo, useState } from "react"
import { UnfoldVerticalIcon } from "lucide-react"

import { languageForPath, type HighlightedToken } from "@/lib/highlight"
import { useHighlight } from "@/lib/use-highlight"
import { cn } from "@/lib/utils"

/** Wait this long after the diff last changed before colouring it (it updates while the agent works). */
const HIGHLIGHT_DELAY_MS = 100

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

/**
 * The two sides of a diff as text: the new file (unchanged and added lines) and the old one
 * (unchanged and removed lines), and where each diff line is in them. Each side is coloured as
 * a whole, so comments and strings that span lines come out right.
 */
function sides(lines: DiffLine[]) {
  const after: string[] = []
  const before: string[] = []
  const at = lines.map((line) => {
    if (line.kind === "add")
      return { side: "after" as const, index: after.push(line.text) - 1 }
    if (line.kind === "del")
      return { side: "before" as const, index: before.push(line.text) - 1 }
    if (line.kind === "ctx") {
      before.push(line.text)
      return { side: "after" as const, index: after.push(line.text) - 1 }
    }
    return null
  })
  return { after: after.join("\n"), before: before.join("\n"), at }
}

/** The tokens of a line if they still spell its text (the diff may have changed since). */
function tokensFor(
  lines: HighlightedToken[][] | undefined,
  index: number,
  text: string
) {
  const tokens = lines?.[index]
  if (!tokens) return null
  return tokens.map((t) => t.content).join("") === text ? tokens : null
}

/** A row of the view: a line of the diff (by its index), or a fold that hides unchanged lines. */
type Row =
  | { type: "line"; index: number }
  | { type: "fold"; key: string; first: number; count: number }

/** A fold shorter than this is not worth a row of its own: its lines are shown. */
const MIN_FOLD = 3
/** Unchanged lines shown around each change in the git panel. */
export const DIFF_CONTEXT = 10
/** Lines a click on a fold reveals. */
const REVEAL_STEP = 50
const NONE_OPEN = new Map<string, number>()
const WHOLE_FILE_KEY = "my-code.diffWholeFile"

/** Whether diffs show the whole file (remembered) or only the parts around the changes. */
export function useWholeFile() {
  const [whole, setWhole] = useState(
    () => localStorage.getItem(WHOLE_FILE_KEY) === "1"
  )
  const set = (value: boolean) => {
    localStorage.setItem(WHOLE_FILE_KEY, value ? "1" : "0")
    setWhole(value)
  }
  return [whole, set] as const
}

/** The switch between the whole file and the changes only, for the bar above a diff. */
export function WholeFileToggle({
  whole,
  onChange,
}: {
  whole: boolean
  onChange: (whole: boolean) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!whole)}
      className="shrink-0 rounded px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {whole ? "Show changes only" : "Show whole file"}
    </button>
  )
}

/**
 * The rows to show: every line within `context` lines of a change, the unchanged lines between
 * them folded. `revealed` says how many lines of a fold the user has shown already, by its key:
 * the line number of its first line in the new file, which stays the same while the agent
 * changes other parts of the file. They are shown next to the change they belong to: at the end
 * of a fold at the top of the file, at the start of any other.
 */
function foldRows(
  lines: DiffLine[],
  context: number | null,
  revealed: Map<string, number>
): Row[] {
  const all = lines.map((_, index): Row => ({ type: "line", index }))
  if (context === null) return all
  const keep = lines.map((line) => line.kind !== "ctx")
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
  const rows: Row[] = []
  let start = -1
  const flush = (end: number) => {
    if (start < 0) return
    const key = `${lines[start].no ?? start}`
    const shown = revealed.get(key) ?? 0
    const hidden = end - start - shown
    const push = (from: number, to: number) => {
      for (let i = from; i < to; i++) rows.push({ type: "line", index: i })
    }
    if (hidden < MIN_FOLD) push(start, end)
    else if (start === 0) {
      // Before the first change: reveal upwards from the change.
      rows.push({ type: "fold", key, first: start, count: hidden })
      push(end - shown, end)
    } else {
      push(start, start + shown)
      rows.push({ type: "fold", key, first: start + shown, count: hidden })
    }
    start = -1
  }
  lines.forEach((_, index) => {
    if (keep[index]) {
      flush(index)
      rows.push({ type: "line", index })
    } else if (start < 0) start = index
  })
  flush(lines.length)
  return rows
}

/** True if showing `lines` with `context` lines around each change hides anything. */
export function hidesLines(lines: DiffLine[], context: number) {
  return foldRows(lines, context, NONE_OPEN).some((row) => row.type === "fold")
}

export function DiffView({
  lines,
  path,
  context = null,
}: {
  lines: DiffLine[]
  /** The file, to pick the language for the colours; none: no colours. */
  path?: string
  /**
   * Show only this many unchanged lines around each change and fold the rest (a click on a
   * fold shows its lines); null: the whole file.
   */
  context?: number | null
}) {
  const language = path ? languageForPath(path) : null
  // Coloured as whole files, also the folded parts: a comment that starts in a fold is right.
  const { after, before, at } = useMemo(() => sides(lines), [lines])
  const newSide = useHighlight(after, language, HIGHLIGHT_DELAY_MS)
  const oldSide = useHighlight(
    before,
    before ? language : null,
    HIGHLIGHT_DELAY_MS
  )
  // How many lines of each fold the user has revealed, for this file.
  const [unfolded, setUnfolded] = useState<{
    path: string | undefined
    revealed: Map<string, number>
  }>({ path, revealed: new Map() })
  // Switching to the whole file and back folds everything again.
  const [lastContext, setLastContext] = useState(context)
  if (lastContext !== context) {
    setLastContext(context)
    setUnfolded({ path, revealed: new Map() })
  }
  const revealed = unfolded.path === path ? unfolded.revealed : NONE_OPEN
  const rows = useMemo(
    () => foldRows(lines, context, revealed),
    [lines, context, revealed]
  )
  const reveal = (key: string) =>
    setUnfolded({
      path,
      revealed: new Map(revealed).set(
        key,
        (revealed.get(key) ?? 0) + REVEAL_STEP
      ),
    })

  return (
    <div className="min-w-max py-1 font-mono text-xs leading-5">
      {rows.map((row) => {
        if (row.type === "fold") {
          return (
            <button
              key={`fold-${row.key}`}
              type="button"
              onClick={() => reveal(row.key)}
              title={
                row.count > REVEAL_STEP
                  ? `Show ${REVEAL_STEP} more lines`
                  : "Show these lines"
              }
              className={cn(
                "flex w-full items-center gap-2 px-3 text-left text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
                ROW.gap
              )}
            >
              <UnfoldVerticalIcon className="size-3.5 shrink-0" aria-hidden />
              {row.count} unchanged lines
            </button>
          )
        }
        const index = row.index
        const line = lines[index]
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
        const where = at[index]
        const tokens = where
          ? tokensFor(
              (where.side === "after" ? newSide : oldSide)?.lines,
              where.index,
              line.text
            )
          : null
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
            {tokens && line.text ? (
              <span className="shiki-code pr-4 whitespace-pre">
                {tokens.map((token, i) => (
                  <span key={i} style={token.style}>
                    {token.content}
                  </span>
                ))}
              </span>
            ) : (
              <span className="pr-4 whitespace-pre">{line.text || " "}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
