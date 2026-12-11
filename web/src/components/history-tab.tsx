import { useEffect, useMemo, useRef, useState } from "react"

import { STATUS } from "@/components/change-status"
import { DiffView, parseDiff } from "@/components/diff-view"
import type {
  ChangesInfo,
  CommitDiffInfo,
  CommitFilesInfo,
  LogInfo,
} from "@/lib/agent"
import { cn } from "@/lib/utils"

export interface HistoryProps {
  log: LogInfo | null
  /** The files of the commit last asked for (may be of another commit than the selected one). */
  files: CommitFilesInfo | null
  diff: CommitDiffInfo | null
  /** The current branch: the list is read again when it changes. */
  branch: string | null
  onRequestLog: () => void
  onRequestCommit: (hash: string) => void
  onRequestDiff: (hash: string, path: string) => void
}

const formatTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })

/** The commits of the current branch; a click shows the files and diffs of that commit. */
export function HistoryTab({
  log,
  files,
  diff,
  branch,
  changes,
  onRequestLog,
  onRequestCommit,
  onRequestDiff,
}: HistoryProps & { changes: ChangesInfo }) {
  const [hash, setHash] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<string | null>(null)

  // Read again when the branch changes or files change (the agent may have committed).
  useEffect(() => {
    onRequestLog()
  }, [branch, changes, onRequestLog])

  const commit = log?.commits.find((c) => c.hash === hash) ?? null
  useEffect(() => {
    if (commit) onRequestCommit(commit.hash)
  }, [commit?.hash, onRequestCommit]) // eslint-disable-line react-hooks/exhaustive-deps

  const shownFiles = commit && files?.hash === commit.hash ? files : null
  const file =
    shownFiles?.files.find((f) => f.path === selectedFile) ??
    shownFiles?.files[0] ??
    null
  const path = file?.path
  useEffect(() => {
    if (commit && path) onRequestDiff(commit.hash, path)
  }, [commit?.hash, path, onRequestDiff]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown =
    diff && commit && diff.hash === commit.hash && diff.path === path
      ? diff
      : null
  const lines = useMemo(
    () => (shown && !shown.error ? parseDiff(shown.text) : []),
    [shown]
  )

  // The first change comes into view when a file is opened.
  const scroller = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string | null>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el || !shown || shown.error) return
    const key = `${shown.hash}:${shown.path}`
    if (scrolledFor.current === key) return
    scrolledFor.current = key
    const first = el.querySelector<HTMLElement>("[data-change]")
    el.scrollTop = first
      ? Math.max(0, first.offsetTop - el.clientHeight / 3)
      : 0
    el.scrollLeft = 0
  }, [shown, lines])

  if (!log) return <p className="p-3 text-muted-foreground">Loading…</p>
  if (log.error) {
    return (
      <p role="alert" className="p-3 text-destructive">
        {log.error}
      </p>
    )
  }
  if (log.commits.length === 0) {
    return <p className="p-3 text-muted-foreground">No commits yet.</p>
  }

  return (
    <>
      <ul
        aria-label="Commits"
        className="max-h-[35%] shrink-0 overflow-y-auto border-b p-1"
      >
        {log.commits.map((c) => (
          <li key={c.hash}>
            <button
              type="button"
              aria-current={c.hash === commit?.hash ? "true" : undefined}
              title={`${c.short} · ${c.author} · ${formatTime(c.time)}`}
              onClick={() => {
                setHash(c.hash)
                setSelectedFile(null)
              }}
              className={cn(
                "flex w-full min-w-0 flex-col rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                c.hash === commit?.hash && "bg-muted"
              )}
            >
              <span
                className={cn(
                  "truncate",
                  c.hash === commit?.hash && "font-medium"
                )}
              >
                {c.subject}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                <span className="font-mono">{c.short}</span> · {c.author} ·{" "}
                {formatTime(c.time)}
              </span>
            </button>
          </li>
        ))}
        {log.truncated && (
          <li className="px-2 py-1 text-xs text-muted-foreground">
            Only the latest {log.commits.length} commits are listed.
          </li>
        )}
      </ul>

      {!commit ? (
        <p className="p-3 text-muted-foreground">
          Choose a commit to see what it changed.
        </p>
      ) : !shownFiles ? (
        <p className="p-3 text-muted-foreground">Loading…</p>
      ) : shownFiles.error ? (
        <p role="alert" className="p-3 text-destructive">
          {shownFiles.error}
        </p>
      ) : shownFiles.files.length === 0 ? (
        <p className="p-3 text-muted-foreground">
          This commit changed no files.
        </p>
      ) : (
        <>
          <ul
            aria-label="Files of the commit"
            className="max-h-[25%] shrink-0 overflow-y-auto border-b p-1"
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
                    onClick={() => setSelectedFile(f.path)}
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
              <p className="p-3 text-muted-foreground">No lines to show.</p>
            ) : (
              <DiffView lines={lines} />
            )}
          </div>
        </>
      )}
    </>
  )
}
