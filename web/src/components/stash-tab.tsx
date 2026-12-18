import { useEffect, useState } from "react"

import { CommitView } from "@/components/commit-view"
import { formatTime } from "@/components/history-tab"
import { Button } from "@/components/ui/button"
import type {
  CommitFilesInfo,
  StashInfo,
  StashResultInfo,
  StashesInfo,
} from "@/lib/agent"
import { cn } from "@/lib/utils"

export interface StashProps {
  onRequestStashes: () => void
  stashes: StashesInfo | null
  result: StashResultInfo
  files: CommitFilesInfo | null
  onRequestCommit: (hash: string) => void
  /** Opens a file's diff in a tab (keep: a tab of its own, not the preview one). */
  onOpenFile: (hash: string, path: string, keep: boolean) => void
  /** The commit file shown in a tab now, if any. */
  shown: { hash: string; path: string } | null
  onAction: (action: "apply" | "pop" | "drop", stash: StashInfo) => void
  onClearResult: () => void
}

/** The stashes of the repository: pick one to see its files and diffs, apply / pop / drop it. */
export function StashTab({
  stashes,
  result,
  files,
  locked,
  onRequestCommit,
  onOpenFile,
  shown,
  onAction,
  onClearResult,
}: StashProps & { locked: boolean }) {
  const [hash, setHash] = useState<string | null>(null)
  // Dropping asks once more: a dropped stash is hard to get back.
  const [confirmDrop, setConfirmDrop] = useState<string | null>(null)

  // A success fades away; an error stays.
  useEffect(() => {
    if (result.status !== "done") return
    const timer = setTimeout(onClearResult, 6000)
    return () => clearTimeout(timer)
  }, [result, onClearResult])

  const selected = stashes?.stashes.find((s) => s.hash === hash) ?? null
  const working = result.status === "working"

  if (!stashes) return <p className="p-3 text-muted-foreground">Loading…</p>
  if (stashes.error) {
    return (
      <p role="alert" className="p-3 text-destructive">
        {stashes.error}
      </p>
    )
  }

  const note =
    result.status === "done" || result.status === "error" ? (
      <p
        role={result.status === "error" ? "alert" : "status"}
        className={cn(
          "max-h-28 overflow-auto border-b px-3 py-1 text-xs whitespace-pre-wrap",
          result.status === "error"
            ? "text-destructive"
            : "text-muted-foreground"
        )}
      >
        {result.status === "error" ? `${result.action} failed: ` : ""}
        {result.text}
      </p>
    ) : null

  if (stashes.stashes.length === 0) {
    return (
      <>
        {note}
        <p className="p-3 text-muted-foreground">
          Nothing is stashed. Tick files in Changes and use Stash to put them
          aside.
        </p>
      </>
    )
  }

  return (
    <>
      {note}
      <ul
        aria-label="Stashes"
        className="shrink-0 border-b p-1"
      >
        {stashes.stashes.map((s) => {
          const isSelected = s.hash === selected?.hash
          return (
            <li key={s.hash}>
              <button
                type="button"
                aria-current={isSelected ? "true" : undefined}
                onClick={() => {
                  setHash(s.hash)
                  setConfirmDrop(null)
                }}
                className={cn(
                  "flex w-full min-w-0 flex-col rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                  isSelected && "bg-muted"
                )}
              >
                <span className={cn("truncate", isSelected && "font-medium")}>
                  {s.message}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {s.branch ? `${s.branch} · ` : ""}
                  {formatTime(s.time)}
                </span>
              </button>
              {isSelected && (
                <div className="flex gap-1 px-2 pt-1 pb-1.5">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={locked || working}
                    title="Put the changes back and keep the stash"
                    onClick={() => onAction("apply", s)}
                  >
                    Apply
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={locked || working}
                    title="Put the changes back and remove the stash"
                    onClick={() => onAction("pop", s)}
                  >
                    Pop
                  </Button>
                  {confirmDrop === s.hash ? (
                    <Button
                      size="xs"
                      variant="destructive"
                      disabled={locked || working}
                      onClick={() => {
                        setConfirmDrop(null)
                        onAction("drop", s)
                      }}
                    >
                      Really drop?
                    </Button>
                  ) : (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={locked || working}
                      title="Remove the stash without applying it"
                      onClick={() => setConfirmDrop(s.hash)}
                    >
                      Drop
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <CommitView
        hash={selected?.hash ?? null}
        hint="Choose a stash to see what it holds."
        files={files}
        onRequestCommit={onRequestCommit}
        onOpenFile={onOpenFile}
        shown={shown && selected && shown.hash === selected.hash ? shown.path : null}
      />
    </>
  )
}
