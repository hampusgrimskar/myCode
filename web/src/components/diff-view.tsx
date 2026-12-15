import { useMemo, useRef, useState, type RefObject } from "react"
import {
  ChevronDownIcon,
  ChevronUpIcon,
  Columns2Icon,
  Rows2Icon,
  UnfoldVerticalIcon,
  WrapTextIcon,
} from "lucide-react"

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
  /** Line number in the old file (removed and unchanged lines). */
  oldNo?: number | null
  /** The first line of a block of changes. */
  start?: boolean
  /** Which block of changes an added or removed line is in (0 = first). */
  block?: number
}

/** Parses the unified diff the server sends (from the first hunk on). */
export function parseDiff(text: string): DiffLine[] {
  const lines: DiffLine[] = []
  let no = 0
  let oldNo = 0
  let hunks = 0
  for (const line of text.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) {
      oldNo = Number(hunk[1])
      no = Number(hunk[2])
      // Several hunks: the file is shown in parts (a large file), with a gap between them.
      if (hunks++ > 0) lines.push({ kind: "gap", text: "", no: null })
    } else if (line.startsWith("+"))
      lines.push({ kind: "add", text: line.slice(1), no: no++ })
    else if (line.startsWith("-"))
      lines.push({ kind: "del", text: line.slice(1), no: null, oldNo: oldNo++ })
    else if (line.startsWith(" "))
      lines.push({ kind: "ctx", text: line.slice(1), no: no++, oldNo: oldNo++ })
    else if (line.startsWith("\\"))
      lines.push({ kind: "note", text: line.slice(2), no: null })
  }
  // Where each block of added or removed lines starts.
  let inBlock = false
  let blocks = 0
  for (const line of lines) {
    const changed = line.kind === "add" || line.kind === "del"
    if (changed && !inBlock) {
      line.start = true
      blocks++
    }
    if (changed) line.block = blocks - 1
    inBlock = changed
  }
  return lines
}

/** How many blocks of changes the lines have. */
export const countBlocks = (lines: DiffLine[]) =>
  lines.reduce((count, line) => (line.start ? count + 1 : count), 0)

/** Ticking blocks of changes in a diff (to commit only some of them). */
export interface BlockPicker {
  isTicked: (block: number) => boolean
  onToggle: (block: number) => void
  /** Enabled? */
  disabled?: boolean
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
type FoldRow = { type: "fold"; key: string; first: number; count: number }
type Row = { type: "line"; index: number } | FoldRow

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
  split = false,
  wrap = false,
  blocks,
}: {
  lines: DiffLine[]
  /** The file, to pick the language for the colours; none: no colours. */
  path?: string
  /**
   * Show only this many unchanged lines around each change and fold the rest (a click on a
   * fold shows its lines); null: the whole file.
   */
  context?: number | null
  /** The old and new file side by side, instead of one column. */
  split?: boolean
  /** Long lines wrap in one column too, instead of making the view wider. */
  wrap?: boolean
  /** A checkbox at the start of each block of changes, to commit only some of them. */
  blocks?: BlockPicker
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

  const tokensOf = (index: number) => {
    const where = at[index]
    return where
      ? tokensFor(
          (where.side === "after" ? newSide : oldSide)?.lines,
          where.index,
          lines[index].text
        )
      : null
  }
  const foldButton = (row: FoldRow) => (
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
  const gapRow = (index: number) => (
    <div
      key={index}
      className={cn("px-3 text-center text-muted-foreground", ROW.gap)}
    >
      ⋯{lines[index].text && ` ${lines[index].text}`}
    </div>
  )
  // With a block picker: a column in front with a checkbox where each block starts, and the
  // lines of blocks that are not ticked faded.
  const pickGutter = (line: DiffLine | undefined) => {
    if (!blocks) return null
    const block = line?.start ? line.block : undefined
    return (
      <span className="flex w-5 shrink-0 justify-center pt-0.5">
        {block !== undefined && (
          <input
            type="checkbox"
            aria-label={`Commit change ${block + 1}`}
            title="Commit this change (untick to leave it out of the commit)"
            checked={blocks.isTicked(block)}
            disabled={blocks.disabled}
            onChange={() => blocks.onToggle(block)}
            className="size-3.5 cursor-pointer accent-foreground"
          />
        )}
      </span>
    )
  }
  // The line number column fits the largest number of the file, plus room before the sign.
  const digits = String(
    lines.reduce((most, line) => Math.max(most, line.no ?? 0, line.oldNo ?? 0), 0)
  ).length
  const numberWidth = { width: `calc(${digits}ch + 0.75rem)` }
  const leftOut = (line: DiffLine | undefined) =>
    blocks !== undefined && line?.block !== undefined && !blocks.isTicked(line.block)

  if (split) {
    // Side by side: the old file on the left, the new one on the right; removed and added lines
    // of a change face each other. Long lines wrap, so both halves stay in view.
    const cell = (index: number | null, side: "old" | "new") => {
      const edge = side === "new" && "border-l"
      if (index === null) return <div className={cn("bg-muted/40", edge)} />
      const line = lines[index]
      return (
        <div className={cn("flex min-w-0", ROW[line.kind], edge)}>
          <span style={numberWidth} className="shrink-0 pr-1.5 text-right text-muted-foreground/70 select-none">
            {(side === "old" ? line.oldNo : line.no) ?? ""}
          </span>
          <span className="w-3 shrink-0 text-muted-foreground select-none">
            {MARK[line.kind]}
          </span>
          <Code line={line} tokens={tokensOf(index)} wrap />
        </div>
      )
    }
    return (
      <div className="w-full py-1 font-mono text-(length:--code-size) leading-[1.667]">
        {splitRows(rows, lines).map((row) => {
          if (row.type === "fold") return foldButton(row)
          if (row.type === "gap") return gapRow(row.index)
          const first = lines[row.left ?? row.right ?? -1]
          return (
            <div
              key={row.key}
              data-change={row.start ? "" : undefined}
              className={cn("flex", leftOut(first) && "[&>*:not(:first-child)]:opacity-45")}
            >
              {pickGutter(row.start ? first : undefined)}
              <div className="grid min-w-0 flex-1 grid-cols-2">
                {cell(row.left, "old")}
                {cell(row.right, "new")}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div className={cn("py-1 font-mono text-(length:--code-size) leading-[1.667]", wrap ? "w-full" : "min-w-max")}>
      {rows.map((row) => {
        if (row.type === "fold") return foldButton(row)
        const index = row.index
        const line = lines[index]
        if (line.kind === "gap") return gapRow(index)
        return (
          <div
            key={index}
            data-change={line.start ? "" : undefined}
            className={cn("flex", ROW[line.kind], leftOut(line) && "[&>*:not(:first-child)]:opacity-45")}
          >
            {pickGutter(line)}
            <span style={numberWidth} className="shrink-0 pr-1.5 text-right text-muted-foreground/70 select-none">
              {line.no ?? ""}
            </span>
            <span className="w-3 shrink-0 text-muted-foreground select-none">
              {MARK[line.kind]}
            </span>
            <Code line={line} tokens={tokensOf(index)} wrap={wrap} />
          </div>
        )
      })}
    </div>
  )
}

/** The text of a line, coloured when its tokens are known. */
function Code({
  line,
  tokens,
  wrap = false,
}: {
  line: DiffLine
  tokens: HighlightedToken[] | null
  /** Long lines wrap (side by side) instead of making the view wider. */
  wrap?: boolean
}) {
  const layout = wrap
    ? "min-w-0 pr-2 whitespace-pre-wrap [overflow-wrap:anywhere]"
    : "pr-4 whitespace-pre"
  if (tokens && line.text) {
    return (
      <span className={cn("shiki-code", layout)}>
        {tokens.map((token, i) => (
          <span key={i} style={token.style}>
            {token.content}
          </span>
        ))}
      </span>
    )
  }
  return <span className={layout}>{line.text || " "}</span>
}

type SplitRow =
  | FoldRow
  | { type: "gap"; index: number }
  /** A line on each side (an index into the diff's lines), or an empty side (null). */
  | { type: "pair"; key: string; left: number | null; right: number | null; start: boolean }

/**
 * The rows side by side: an unchanged line on both sides, and each block of changes as its
 * removed lines (left) next to its added lines (right), as many rows as the longer of the two.
 */
function splitRows(rows: Row[], lines: DiffLine[]): SplitRow[] {
  const out: SplitRow[] = []
  let removed: number[] = []
  let added: number[] = []
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      out.push({
        type: "pair",
        key: `c${removed[i] ?? added[i]}`,
        left: removed[i] ?? null,
        right: added[i] ?? null,
        start: i === 0,
      })
    }
    removed = []
    added = []
  }
  for (const row of rows) {
    if (row.type === "fold") {
      flush()
      out.push(row)
      continue
    }
    const line = lines[row.index]
    if (line.kind === "del") {
      // Git lists a change's removed lines before its added ones: a removed line after added
      // ones starts the next change.
      if (added.length > 0) flush()
      removed.push(row.index)
    } else if (line.kind === "add") added.push(row.index)
    else {
      flush()
      if (line.kind === "gap") out.push({ type: "gap", index: row.index })
      else out.push({ type: "pair", key: `l${row.index}`, left: row.index, right: row.index, start: false })
    }
  }
  flush()
  return out
}

const SIDE_BY_SIDE_KEY = "my-code.diffSideBySide"

/** Whether diffs show the old and new file side by side (remembered) or in one column. */
export function useSideBySide() {
  const [split, setSplit] = useState(
    () => localStorage.getItem(SIDE_BY_SIDE_KEY) === "1"
  )
  const set = (value: boolean) => {
    localStorage.setItem(SIDE_BY_SIDE_KEY, value ? "1" : "0")
    setSplit(value)
  }
  return [split, set] as const
}

const WRAP_KEY = "my-code.diffWrap"

/** Whether long lines of a one-column diff wrap (the default; remembered) or scroll sideways. */
export function useWrap() {
  const [wrap, setWrap] = useState(() => localStorage.getItem(WRAP_KEY) !== "0")
  const set = (value: boolean) => {
    localStorage.setItem(WRAP_KEY, value ? "1" : "0")
    setWrap(value)
  }
  return [wrap, set] as const
}

/** The line wrap switch for the bar above a one-column diff (side by side always wraps). */
export function WrapToggle({
  wrap,
  onChange,
}: {
  wrap: boolean
  onChange: (wrap: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={wrap}
      title={wrap ? "Do not wrap long lines" : "Wrap long lines"}
      onClick={() => onChange(!wrap)}
      className="flex shrink-0 items-center rounded p-0.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:text-foreground"
    >
      <WrapTextIcon className="size-3.5" aria-hidden />
      <span className="sr-only">Wrap long lines</span>
    </button>
  )
}

/** The switch between one column and side by side, for the bar above a diff. */
export function SideBySideToggle({
  split,
  onChange,
}: {
  split: boolean
  onChange: (split: boolean) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={split}
      title={split ? "Show the diff in one column" : "Show the old and new file side by side"}
      onClick={() => onChange(!split)}
      className="flex shrink-0 items-center rounded p-0.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:text-foreground"
    >
      {split ? <Rows2Icon className="size-3.5" aria-hidden /> : <Columns2Icon className="size-3.5" aria-hidden />}
      <span className="sr-only">Side by side</span>
    </button>
  )
}

/**
 * Previous / next change buttons for the bar above a diff: they scroll `scroller` (the diff's
 * scroll area, `relative`) to the block of changes above or below the one in view.
 */
export function ChangeNav({
  scroller,
}: {
  scroller: RefObject<HTMLDivElement | null>
}) {
  // The block jumped to last and where the view was then: pressing again with the view at
  // the end of the file (where it cannot scroll to the next block) still moves on.
  const last = useRef<{ target: HTMLElement; top: number } | null>(null)
  const go = (step: 1 | -1) => {
    const el = scroller.current
    if (!el) return
    const marks = [...el.querySelectorAll<HTMLElement>("[data-change]")]
    if (marks.length === 0) return
    const anchor = el.scrollTop + el.clientHeight / 3
    // Pressed again without scrolling in between: on from the block jumped to last (at the end
    // of the file the view cannot scroll to the next one, so its position would not do).
    const previous = last.current
    const target =
      previous && previous.top === el.scrollTop && marks.includes(previous.target)
        ? marks[marks.indexOf(previous.target) + step]
        : step > 0
          ? marks.find((m) => m.offsetTop > anchor + 2)
          : marks.findLast((m) => m.offsetTop < anchor - 2)
    if (!target) return
    el.scrollTop = Math.max(0, target.offsetTop - el.clientHeight / 3)
    last.current = { target, top: el.scrollTop }
    // Shows which block it is, also when the view could not scroll to it.
    target.classList.remove("change-flash")
    void target.offsetWidth
    target.classList.add("change-flash")
  }
  const button = (step: 1 | -1) => (
    <button
      type="button"
      title={step > 0 ? "Next change" : "Previous change"}
      onClick={() => go(step)}
      className="flex shrink-0 items-center rounded p-0.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {step > 0 ? <ChevronDownIcon className="size-3.5" aria-hidden /> : <ChevronUpIcon className="size-3.5" aria-hidden />}
      <span className="sr-only">{step > 0 ? "Next change" : "Previous change"}</span>
    </button>
  )
  return (
    <span className="flex shrink-0 items-center">
      {button(-1)}
      {button(1)}
    </span>
  )
}
