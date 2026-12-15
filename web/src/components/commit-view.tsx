import { useEffect, useMemo, useRef, useState } from "react"

import { STATUS } from "@/components/change-status"
import { SplitHandle, useStoredSplit } from "@/components/resize-handle"
import {
  ChangeNav,
  DIFF_CONTEXT,
  DiffView,
  SideBySideToggle,
  WrapToggle,
  WholeFileToggle,
  hidesLines,
  parseDiff,
  useSideBySide,
  useWrap,
  useWholeFile,
} from "@/components/diff-view"
import type { CommitDiffInfo, CommitFilesInfo } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface CommitViewProps {
  /** The commit (or stash commit) to show; null: nothing chosen. */
  hash: string | null
  /** What to say while nothing is chosen. */
  hint: string
  /** The files of the commit last asked for (may be of another commit than `hash`). */
  files: CommitFilesInfo | null
  diff: CommitDiffInfo | null
  onRequestCommit: (hash: string) => void
  onRequestDiff: (hash: string, path: string) => void
}

/** The files a commit changed, and the diff of the selected one. */
export function CommitView({
  hash,
  hint,
  files,
  diff,
  onRequestCommit,
  onRequestDiff,
}: CommitViewProps) {
  // The file picked, and in which commit (a pick of another commit does not count).
  const [picked, setPicked] = useState<{ hash: string; path: string } | null>(
    null
  )
  const selectedFile = picked?.hash === hash ? picked.path : null

  useEffect(() => {
    if (hash) onRequestCommit(hash)
  }, [hash, onRequestCommit])

  const shownFiles = hash && files?.hash === hash ? files : null
  const file =
    shownFiles?.files.find((f) => f.path === selectedFile) ??
    shownFiles?.files[0] ??
    null
  const path = file?.path
  useEffect(() => {
    if (hash && path) onRequestDiff(hash, path)
  }, [hash, path, onRequestDiff])

  // The file list's share of the height (at most; a short list takes less).
  const area = useRef<HTMLDivElement>(null)
  const [listSplit, setListSplit, storeListSplit] = useStoredSplit("my-code.commitViewFileList", 0.25, 0.08, 0.85)
  const [whole, setWhole] = useWholeFile()
  const [split, setSplit] = useSideBySide()
  const [wrap, setWrap] = useWrap()
  const shown =
    diff && hash && diff.hash === hash && diff.path === path ? diff : null
  const lines = useMemo(
    () => (shown && !shown.error ? parseDiff(shown.text) : []),
    [shown]
  )
  const folds = useMemo(() => hidesLines(lines, DIFF_CONTEXT), [lines])

  // The first change comes into view when a file is opened.
  const scroller = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string | null>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el || !shown || shown.error) return
    const key = `${shown.hash}:${shown.path}:${whole}`
    if (scrolledFor.current === key) return
    scrolledFor.current = key
    // Folded, the first change is near the top already: start there, with the fold above it.
    const first = whole ? el.querySelector<HTMLElement>("[data-change]") : null
    el.scrollTop = first
      ? Math.max(0, first.offsetTop - el.clientHeight / 3)
      : 0
    el.scrollLeft = 0
  }, [shown, lines, whole])

  if (!hash) return <p className="p-3 text-muted-foreground">{hint}</p>
  if (!shownFiles) return <p className="p-3 text-muted-foreground">Loading…</p>
  if (shownFiles.error) {
    return (
      <p role="alert" className="p-3 text-destructive">
        {shownFiles.error}
      </p>
    )
  }
  if (shownFiles.files.length === 0) {
    return <p className="p-3 text-muted-foreground">No files changed.</p>
  }
  return (
    <div ref={area} className="flex min-h-0 flex-1 flex-col">
      <ul
        aria-label="Files"
        style={{ maxHeight: `${listSplit * 100}%` }}
        className="shrink-0 overflow-y-auto p-1"
      >
        {shownFiles.files.map((f) => {
          const status = STATUS[f.status]
          const slash = f.path.lastIndexOf("/")
          return (
            <li key={f.path}>
              <button
                type="button"
                title={`${status.label}: ${f.path}`}
                aria-current={f.path === path ? "true" : undefined}
                onClick={() => hash && setPicked({ hash, path: f.path })}
                className={cn(
                  "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                  f.path === path && "bg-muted"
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
                  <span className={cn(f.path === path && "font-medium")}>
                    {f.path.slice(slash + 1)}
                  </span>
                  {slash >= 0 && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {f.path.slice(0, slash)}
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-mono text-xs">
                  {f.added === null ? (
                    <span className="text-muted-foreground">binary</span>
                  ) : (
                    <>
                      {f.added > 0 && (
                        <span className="text-green-600 dark:text-green-400">
                          +{f.added}
                        </span>
                      )}
                      {f.added > 0 && f.removed ? " " : ""}
                      {f.removed ? (
                        <span className="text-red-600 dark:text-red-400">
                          −{f.removed}
                        </span>
                      ) : null}
                    </>
                  )}
                </span>
              </button>
            </li>
          )
        })}
        {shownFiles.truncated && (
          <li className="px-2 py-1 text-xs text-muted-foreground">
            Only the first files are listed.
          </li>
        )}
      </ul>
      <SplitHandle
        label="Resize the file list"
        fraction={listSplit}
        min={0.08}
        max={0.85}
        container={() => area.current}
        onChange={setListSplit}
        onDone={storeListSplit}
      />
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
        <span className="min-w-0 truncate font-mono" title={path}>
          {path}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {shown?.partial && (
            <span className="shrink-0">Large file: parts only</span>
          )}
          {!shown?.partial && (whole || folds) && (
            <WholeFileToggle whole={whole} onChange={setWhole} />
          )}
          {!split && <WrapToggle wrap={wrap} onChange={setWrap} />}
          <SideBySideToggle split={split} onChange={setSplit} />
          <ChangeNav scroller={scroller} />
        </span>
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
          <p className="p-3 text-muted-foreground">No lines to show.</p>
        ) : (
          <DiffView
            lines={lines}
            path={path}
            context={whole ? null : DIFF_CONTEXT}
            split={split}
            wrap={wrap}
          />
        )}
      </div>
    </div>
  )
}
