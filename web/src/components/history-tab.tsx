import { useEffect, useState } from "react"
import { XIcon } from "lucide-react"

import { CommitGraph, ROW_HEIGHT } from "@/components/commit-graph"
import { CommitView } from "@/components/commit-view"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type {
  ChangesInfo,
  CommitRef,
  CommitFilesInfo,
  CommitSummary,
  LogInfo,
} from "@/lib/agent"
import { cn } from "@/lib/utils"

export interface HistoryProps {
  log: LogInfo | null
  /** The files of the commit last asked for (may be of another commit than the selected one). */
  files: CommitFilesInfo | null
  /** The current branch: the list is read again when it changes. */
  branch: string | null
  onRequestLog: (all: boolean) => void
  onRequestCommit: (hash: string) => void
  /** Opens a file's diff in a tab (keep: a tab of its own, not the preview one). */
  onOpenFile: (hash: string, path: string, keep: boolean) => void
  /** The commit file shown in a tab now, if any. */
  shown: { hash: string; path: string } | null
}

/** Branch, tag and HEAD labels of a commit; all of them, in full, on hover. */
function Refs({ refs }: { refs: CommitRef[] }) {
  if (refs.length === 0) return null
  const shown = refs.slice(0, 2)
  return (
    <Tooltip>
      <TooltipTrigger
        delay={300}
        render={<span className="flex shrink-0 gap-1" />}
      >
        {shown.map((r) => (
          <span
            key={`${r.kind}:${r.name}`}
            className={cn(
              "max-w-28 truncate rounded px-1 font-mono text-[10px] leading-4",
              REF_STYLE[r.kind]
            )}
          >
            {r.name}
          </span>
        ))}
        {refs.length > shown.length && (
          <span className="font-mono text-[10px] leading-4 text-muted-foreground">
            +{refs.length - shown.length}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-md">
        <ul className="flex flex-col gap-0.5">
          {refs.map((r) => (
            <li key={`${r.kind}:${r.name}`} className="flex items-baseline gap-2">
              <span className="w-12 shrink-0 opacity-70">{REF_KIND[r.kind]}</span>
              <span className="font-mono break-all">{r.name}</span>
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  )
}

const REF_STYLE: Record<CommitRef["kind"], string> = {
  head: "bg-primary text-primary-foreground",
  tag: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
  remote: "bg-muted text-muted-foreground",
  branch: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
}
const REF_KIND: Record<CommitRef["kind"], string> = {
  head: "Current",
  tag: "Tag",
  remote: "Remote",
  branch: "Branch",
}

export const formatTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })

/** One commit of the list: its piece of the graph, refs, subject, short hash, author and time. */
function CommitRow({
  commit,
  width,
  current,
}: {
  commit: CommitSummary
  width: number
  current: boolean
}) {
  return (
    <>
      <CommitGraph
        row={commit.graph}
        width={width}
        merge={commit.parents.length > 1}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <Refs refs={commit.refs} />
          <span className={cn("truncate", current && "font-medium")}>
            {commit.subject}
          </span>
        </span>
        <span className="truncate text-xs text-muted-foreground">
          <span className="font-mono">{commit.short}</span> · {commit.author} ·{" "}
          {formatTime(commit.time)}
        </span>
      </span>
    </>
  )
}

/**
 * The commits of the current branch (or of all branches) as a graph. A click on one replaces the
 * graph with that commit: its row, its full message, and its files and diffs. Close goes back to
 * the graph, scrolled where it was.
 */
export function HistoryTab({
  log,
  files,
  branch,
  changes,
  onRequestLog,
  onRequestCommit,
  onOpenFile,
  shown,
}: HistoryProps & { changes: ChangesInfo }) {
  const [hash, setHash] = useState<string | null>(null)
  // Every branch and tag, or only what the current branch reaches.
  const [all, setAll] = useState(true)

  // Read again when the branch changes or files change (the agent may have committed).
  useEffect(() => {
    onRequestLog(all)
  }, [all, branch, changes, onRequestLog])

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

  // The full message arrives with the commit's files.
  const message = commit && files?.hash === commit.hash ? files.message : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The graph stays mounted while a commit is open, so it keeps its scroll position. */}
      <div className={cn("flex min-h-0 flex-1 flex-col", commit && "hidden")}>
        <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={all}
            onChange={(event) => setAll(event.target.checked)}
            className="size-3.5 cursor-pointer accent-foreground"
          />
          All branches and tags
        </label>
        <ul aria-label="Commits" className="min-h-0 flex-1 overflow-y-auto p-1">
          {log.commits.map((c) => (
            <li key={c.hash}>
              <button
                type="button"
                onClick={() => setHash(c.hash)}
                style={{ height: ROW_HEIGHT }}
                className="flex w-full min-w-0 items-center gap-1 rounded-md pr-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <CommitRow commit={c} width={log.width} current={false} />
              </button>
            </li>
          ))}
          {log.truncated && (
            <li className="px-2 py-1 text-xs text-muted-foreground">
              Only the latest {log.commits.length} commits are listed.
            </li>
          )}
        </ul>
      </div>
      {commit && (
        <>
          <div className="shrink-0 border-b p-1">
            <div
              style={{ height: ROW_HEIGHT }}
              className="flex min-w-0 items-center gap-1 rounded-md bg-muted pr-1"
            >
              <CommitRow commit={commit} width={log.width} current />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close the commit and show the graph"
                title="Back to the graph"
                onClick={() => setHash(null)}
              >
                <XIcon />
              </Button>
            </div>
            <div className="max-h-40 overflow-y-auto px-2 pt-2 pb-1">
              {message === null ? (
                <p className="text-xs text-muted-foreground">Loading…</p>
              ) : (
                <p className="text-sm break-words whitespace-pre-wrap">
                  {message || commit.subject}
                </p>
              )}
              <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
                {commit.hash}
              </p>
            </div>
          </div>
          <CommitView
            hash={commit.hash}
            hint="Choose a commit to see what it changed."
            files={files}
            onRequestCommit={onRequestCommit}
            onOpenFile={onOpenFile}
            shown={shown?.hash === commit.hash ? shown.path : null}
          />
        </>
      )}
    </div>
  )
}
