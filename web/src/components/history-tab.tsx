import { useEffect, useState } from "react"

import { CommitView } from "@/components/commit-view"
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

export const formatTime = (seconds: number) =>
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

  // Read again when the branch changes or files change (the agent may have committed).
  useEffect(() => {
    onRequestLog()
  }, [branch, changes, onRequestLog])

  const commit = log?.commits.find((c) => c.hash === hash) ?? null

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
              onClick={() => setHash(c.hash)}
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
      <CommitView
        hash={commit?.hash ?? null}
        hint="Choose a commit to see what it changed."
        files={files}
        diff={diff}
        onRequestCommit={onRequestCommit}
        onRequestDiff={onRequestDiff}
      />
    </>
  )
}
