import { useEffect } from "react"

import { STATUS } from "@/components/change-status"
import type { CommitFilesInfo } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface CommitViewProps {
  /** The commit (or stash commit) to show; null: nothing chosen. */
  hash: string | null
  /** What to say while nothing is chosen. */
  hint: string
  /** The files of the commit last asked for (may be of another commit than `hash`). */
  files: CommitFilesInfo | null
  onRequestCommit: (hash: string) => void
  /** Opens a file's diff in a tab: the preview one, or one of its own (`keep`, a double click). */
  onOpenFile: (hash: string, path: string, keep: boolean) => void
  /** The file of this commit shown in a tab now, if any. */
  shown: string | null
}

/** The files a commit changed; a click opens a file's diff in a tab. */
export function CommitView({ hash, hint, files, onRequestCommit, onOpenFile, shown }: CommitViewProps) {
  useEffect(() => {
    if (hash) onRequestCommit(hash)
  }, [hash, onRequestCommit])

  const shownFiles = hash && files?.hash === hash ? files : null
  if (!hash) return <p className="p-3 text-xs text-muted-foreground">{hint}</p>
  if (!shownFiles) return <p className="p-3 text-xs text-muted-foreground">Loading…</p>
  if (shownFiles.error) {
    return (
      <p role="alert" className="p-3 text-xs text-destructive">
        {shownFiles.error}
      </p>
    )
  }
  if (shownFiles.files.length === 0) {
    return <p className="p-3 text-xs text-muted-foreground">No files changed.</p>
  }
  return (
    <ul aria-label="Files" className="p-1">
      {shownFiles.files.map((f) => {
        const status = STATUS[f.status]
        const slash = f.path.lastIndexOf("/")
        const selected = f.path === shown
        return (
          <li key={f.path}>
            <button
              type="button"
              title={`${status.label}: ${f.path}. Double-click to keep the tab.`}
              aria-current={selected ? "true" : undefined}
              onClick={() => onOpenFile(hash, f.path, false)}
              onDoubleClick={() => onOpenFile(hash, f.path, true)}
              className={cn(
                "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                selected && "bg-muted"
              )}
            >
              <span className={cn("w-3 shrink-0 text-center font-mono text-xs font-medium", status.className)}>
                {status.letter}
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className={cn(selected && "font-medium")}>{f.path.slice(slash + 1)}</span>
                {slash >= 0 && <span className="ml-2 text-xs text-muted-foreground">{f.path.slice(0, slash)}</span>}
              </span>
              <span className="shrink-0 font-mono text-xs">
                {f.added === null ? (
                  <span className="text-muted-foreground">binary</span>
                ) : (
                  <>
                    {f.added > 0 && <span className="text-green-600 dark:text-green-400">+{f.added}</span>}
                    {f.added > 0 && f.removed ? " " : ""}
                    {f.removed ? <span className="text-red-600 dark:text-red-400">−{f.removed}</span> : null}
                  </>
                )}
              </span>
            </button>
          </li>
        )
      })}
      {shownFiles.truncated && <li className="px-2 py-1 text-xs text-muted-foreground">Only the first files are listed.</li>}
    </ul>
  )
}
