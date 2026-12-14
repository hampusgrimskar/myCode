import { useEffect, useRef, useState } from "react"

import { CommitGraph, ROW_HEIGHT } from "@/components/commit-graph"
import { CommitView } from "@/components/commit-view"
import { SplitHandle } from "@/components/resize-handle"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type {
  ChangesInfo,
  CommitRef,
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
  onRequestLog: (all: boolean) => void
  onRequestCommit: (hash: string) => void
  onRequestDiff: (hash: string, path: string) => void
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

/** Where the share of the History tab's height that the commit list takes is remembered. */
const SPLIT_KEY = "my-code.historySplit"
const SPLIT_MIN = 0.15
const SPLIT_MAX = 0.85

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
  // Every branch and tag, or only what the current branch reaches.
  const [all, setAll] = useState(true)
  // The commit list's share of the height (the rest is the commit's files and diff).
  const [split, setSplit] = useState(() => {
    const saved = Number(localStorage.getItem(SPLIT_KEY))
    return saved >= SPLIT_MIN && saved <= SPLIT_MAX ? saved : 0.45
  })
  const container = useRef<HTMLDivElement>(null)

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

  return (
    <div ref={container} className="flex min-h-0 flex-1 flex-col">
      <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={all}
          onChange={(event) => setAll(event.target.checked)}
          className="size-3.5 cursor-pointer accent-foreground"
        />
        All branches and tags
      </label>
      <ul
        aria-label="Commits"
        // Until a commit is chosen the list takes the whole height.
        style={commit ? { height: `${split * 100}%` } : undefined}
        className={cn(
          "overflow-y-auto p-1",
          commit ? "shrink-0" : "min-h-0 flex-1"
        )}
      >
        {log.commits.map((c) => (
          <li key={c.hash}>
            <button
              type="button"
              aria-current={c.hash === commit?.hash ? "true" : undefined}
              onClick={() => setHash(c.hash)}
              style={{ height: ROW_HEIGHT }}
              className={cn(
                "flex w-full min-w-0 items-center gap-1 rounded-md pr-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                c.hash === commit?.hash && "bg-muted"
              )}
            >
              <CommitGraph
                row={c.graph}
                width={log.width}
                merge={c.parents.length > 1}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Refs refs={c.refs} />
                  <span
                    className={cn(
                      "truncate",
                      c.hash === commit?.hash && "font-medium"
                    )}
                  >
                    {c.subject}
                  </span>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  <span className="font-mono">{c.short}</span> · {c.author} ·{" "}
                  {formatTime(c.time)}
                </span>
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
      {commit && (
        <>
          <SplitHandle
            label="Resize the commit list"
            fraction={split}
            min={SPLIT_MIN}
            max={SPLIT_MAX}
            container={() => container.current}
            onChange={setSplit}
            onDone={(value) => localStorage.setItem(SPLIT_KEY, String(value))}
          />
          <CommitView
            hash={commit.hash}
            hint="Choose a commit to see what it changed."
            files={files}
            diff={diff}
            onRequestCommit={onRequestCommit}
            onRequestDiff={onRequestDiff}
          />
        </>
      )}
    </div>
  )
}
