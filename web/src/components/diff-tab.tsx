import { useEffect, useMemo, useRef } from "react"

import {
  ChangeNav,
  DIFF_CONTEXT,
  DiffView,
  SideBySideToggle,
  WrapToggle,
  WholeFileToggle,
  countBlocks,
  hidesLines,
  parseDiff,
  useSideBySide,
  useWrap,
  useWholeFile,
  type BlockPicker,
} from "@/components/diff-view"
import type { FileDiffInfo } from "@/lib/agent"

/**
 * A diff in a tab of its own: a changed file of a repository, or a file of a commit or stash.
 * Asked for when the tab opens and whenever `version` changes (the file was written again).
 * `blocks` lets a changed file's blocks of changes be ticked for the next commit.
 */
export function DiffTab({
  path,
  where,
  diff,
  version,
  onRequest,
  blocks,
}: {
  /** The file, relative to its repository. */
  path: string
  /** What the diff is against, under the path ("Changes", "Commit 1a2b3c4"). */
  where: string
  diff: FileDiffInfo | undefined
  version: string
  onRequest: () => void
  blocks?: (total: number) => BlockPicker | undefined
}) {
  // onRequest is a new function each render: only the version decides when to ask again.
  const request = useRef(onRequest)
  useEffect(() => {
    request.current = onRequest
  })
  useEffect(() => {
    request.current()
  }, [version])

  const [whole, setWhole] = useWholeFile()
  const [split, setSplit] = useSideBySide()
  const [wrap, setWrap] = useWrap()
  const lines = useMemo(() => (diff && !diff.error ? parseDiff(diff.text) : []), [diff])
  const folds = useMemo(() => hidesLines(lines, DIFF_CONTEXT), [lines])
  const total = useMemo(() => countBlocks(lines), [lines])

  // The first change comes into view when the diff first shows (not on each update, which would
  // pull the view away from what is being read).
  const scroller = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string | null>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el || !diff || diff.error) return
    const key = `${whole}`
    if (scrolledFor.current === key) return
    scrolledFor.current = key
    const first = whole ? el.querySelector<HTMLElement>("[data-change]") : null
    el.scrollTop = first ? Math.max(0, first.offsetTop - el.clientHeight / 3) : 0
    el.scrollLeft = 0
  }, [diff, lines, whole])

  return (
    <section aria-label={`Diff of ${path}`} className="flex h-full min-w-0 flex-col bg-background">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate font-mono" title={path}>
            {path}
          </span>
          <span className="shrink-0">{where}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {diff?.partial && <span className="shrink-0">Large file: parts only</span>}
          {!diff?.partial && (whole || folds) && <WholeFileToggle whole={whole} onChange={setWhole} />}
          {!split && <WrapToggle wrap={wrap} onChange={setWrap} />}
          <SideBySideToggle split={split} onChange={setSplit} />
          <ChangeNav scroller={scroller} />
        </span>
      </div>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto">
        {!diff ? (
          <p className="p-3 text-muted-foreground">Loading…</p>
        ) : diff.error ? (
          <p role="alert" className="p-3 text-destructive">
            {diff.error}
          </p>
        ) : diff.binary ? (
          <p className="p-3 text-muted-foreground">Binary file.</p>
        ) : lines.length === 0 ? (
          <p className="p-3 text-muted-foreground">No lines to show (for example, an empty file).</p>
        ) : (
          <DiffView
            lines={lines}
            path={path}
            context={whole ? null : DIFF_CONTEXT}
            split={split}
            wrap={wrap}
            blocks={blocks?.(total)}
          />
        )}
      </div>
    </section>
  )
}
