import { useEffect, useMemo, useRef, useState } from "react"
import { ArchiveIcon, SparklesIcon, XIcon } from "lucide-react"

import { STATUS } from "@/components/change-status"
import {
  DIFF_CONTEXT,
  DiffView,
  WholeFileToggle,
  hidesLines,
  parseDiff,
  useWholeFile,
} from "@/components/diff-view"
import { HistoryTab, type HistoryProps } from "@/components/history-tab"
import { StashTab, type StashProps } from "@/components/stash-tab"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type {
  ChangedFile,
  ChangesInfo,
  CommitInfo,
  FileDiffInfo,
} from "@/lib/agent"
import { cn } from "@/lib/utils"

function FileRow({
  file,
  selected,
  ticked,
  touchedAt,
  onSelect,
  onTick,
}: {
  file: ChangedFile
  selected: boolean
  /** Part of the next commit. */
  ticked: boolean
  /** When the file last changed in front of the user; the row flashes then. */
  touchedAt: number | undefined
  onSelect: () => void
  onTick: () => void
}) {
  const status = STATUS[file.status]
  const slash = file.path.lastIndexOf("/")
  const name = file.path.slice(slash + 1)
  const dir = slash < 0 ? "" : file.path.slice(0, slash)
  return (
    <li className="flex items-center gap-1">
      <input
        type="checkbox"
        aria-label={`Commit ${file.path}`}
        checked={ticked}
        onChange={onTick}
        className="ml-1.5 size-3.5 shrink-0 cursor-pointer accent-foreground"
      />
      <button
        // A new key restarts the flash each time the file changes again.
        key={touchedAt}
        type="button"
        title={`${status.label}: ${file.path}`}
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
          selected && "bg-muted",
          touchedAt !== undefined && "change-flash"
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
          <span className={cn(selected && "font-medium")}>{name}</span>
          {dir && (
            <span className="ml-2 text-xs text-muted-foreground">{dir}</span>
          )}
        </span>
        <span className="shrink-0 font-mono text-xs">
          {file.added === null ? (
            <span className="text-muted-foreground">binary</span>
          ) : (
            <>
              {file.added > 0 && (
                <span className="text-green-600 dark:text-green-400">
                  +{file.added}
                </span>
              )}
              {file.added > 0 && file.removed ? " " : ""}
              {file.removed ? (
                <span className="text-red-600 dark:text-red-400">
                  −{file.removed}
                </span>
              ) : null}
            </>
          )}
        </span>
      </button>
    </li>
  )
}

interface ChangesPanelProps {
  changes: ChangesInfo
  /** When each file last changed (ms), for the flash. */
  touched: Record<string, number>
  /** The diff last asked for (may be of another file than the selected one). */
  diff: FileDiffInfo | null
  /** The last commit made from here. */
  commit: CommitInfo
  /** A reply is running (or a session starting): committing waits. */
  locked: boolean
  /** The commit message the agent wrote in the chat when asked (null: none yet). */
  writtenMessage: string | null
  /** The agent was asked for a message: at work, done, or its reply had none. */
  writeState: "idle" | "writing" | "done" | "missing"
  onRequestDiff: (path: string) => void
  /** Asks the agent, in the chat, to write the commit message for these files. */
  onWriteMessage: (files: ChangedFile[]) => void
  /** Commits exactly these files. */
  onCommit: (files: string[], message: string) => void
  /** The user is writing the next message: forget the result of the last commit. */
  onCommitEdit: () => void
  history: HistoryProps
  stash: StashProps
  /** A stash, apply, pop or drop is under way. */
  stashing: boolean
  /** Stashes exactly these files, under this message (may be empty). */
  onStash: (files: string[], message: string) => void
  onClose: () => void
}

/** How the last commit went. */
function CommitNote({ commit }: { commit: CommitInfo }) {
  if (commit.status === "done") {
    return (
      <p
        role="status"
        className="px-3 py-2 text-xs text-green-700 dark:text-green-400"
      >
        Committed <span className="font-mono">{commit.hash}</span>{" "}
        {commit.subject}
      </p>
    )
  }
  if (commit.status === "error") {
    return (
      <pre
        role="alert"
        className="max-h-28 overflow-auto px-3 py-2 text-xs whitespace-pre-wrap text-destructive"
      >
        {commit.error}
      </pre>
    )
  }
  return null
}

/**
 * The files that differ from the last commit, kept up to date while the agent works, and the
 * diff of the selected one with the whole file as context.
 */
export function ChangesPanel({
  changes,
  touched,
  diff,
  commit,
  locked,
  writtenMessage,
  writeState,
  onRequestDiff,
  onWriteMessage,
  onCommit,
  onCommitEdit,
  history,
  stash,
  stashing,
  onStash,
  onClose,
}: ChangesPanelProps) {
  const [tab, setTab] = useState<"changes" | "history" | "stash">("changes")
  // The stash list (for the tab's count): read again when the files change, which a stash,
  // apply or pop does.
  const { onRequestStashes } = stash
  useEffect(() => {
    onRequestStashes()
  }, [changes, onRequestStashes])
  const [selected, setSelected] = useState<string | null>(null)
  // What goes into the next commit: everything, except what the user unticked.
  const [unticked, setUntickedState] = useState<Set<string>>(() => new Set())
  // The message field shows what the user typed, else what the agent wrote in the chat.
  const [typed, setTyped] = useState<string | null>(null)
  const message = typed ?? writtenMessage ?? ""
  const ticked = changes.files
    .filter((f) => !unticked.has(f.path))
    .map((f) => f.path)
  const allTicked = ticked.length === changes.files.length
  const canCommit =
    !locked &&
    commit.status !== "committing" &&
    ticked.length > 0 &&
    message.trim() !== ""
  const submit = () => {
    if (!canCommit) return
    setTyped(message) // kept if the commit fails
    onCommit(ticked, message)
  }
  // The agent writes the message in the chat; it then shows in the field (unless the user typed).
  const canWrite =
    !locked && commit.status !== "committing" && ticked.length > 0
  const write = () => {
    if (!canWrite) return
    setTyped(null)
    onWriteMessage(changes.files.filter((f) => !unticked.has(f.path)))
  }
  const canStash =
    !locked && !stashing && commit.status !== "committing" && ticked.length > 0
  const stashTicked = () => {
    if (canStash) onStash(ticked, message)
  }
  const tick = (path: string) =>
    setUntickedState((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  const tickAll = () =>
    setUntickedState(
      allTicked ? new Set(changes.files.map((f) => f.path)) : new Set()
    )
  const file =
    changes.files.find((f) => f.path === selected) ?? changes.files[0] ?? null
  const path = file?.path
  const signature = file
    ? `${file.status}:${file.added}:${file.removed}:${file.mtime}`
    : ""

  // The diff of the selected file, again each time the file changes.
  useEffect(() => {
    if (path) onRequestDiff(path)
  }, [path, signature, onRequestDiff])

  const shown = diff && diff.path === path ? diff : null
  const [whole, setWhole] = useWholeFile()
  const lines = useMemo(
    () => (shown && !shown.error ? parseDiff(shown.text) : []),
    [shown]
  )
  const folds = useMemo(() => hidesLines(lines, DIFF_CONTEXT), [lines])

  // The first change of a file comes into view when the file is opened (not on each update,
  // which would pull the view away from what is being read).
  const scroller = useRef<HTMLDivElement>(null)
  const scrolledFor = useRef<string | null>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el || !shown || shown.error) return
    const key = `${shown.path}:${whole}`
    if (scrolledFor.current === key) return
    scrolledFor.current = key
    // Folded, the first change is near the top already: start there, with the fold above it.
    const first = whole ? el.querySelector<HTMLElement>("[data-change]") : null
    el.scrollTop = first
      ? Math.max(0, first.offsetTop - el.clientHeight / 3)
      : 0
    el.scrollLeft = 0
  }, [shown, lines, whole])

  return (
    <section
      aria-label="Changes"
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      <header className="flex items-center justify-between gap-2 border-b py-1 pr-1 pl-1.5">
        <div role="tablist" aria-label="Panel" className="flex gap-1">
          {(["changes", "history", "stash"] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`panel-tab-${name}`}
              aria-selected={tab === name}
              aria-controls="panel-tabpanel"
              onClick={() => setTab(name)}
              className={cn(
                "rounded-md px-2 py-1 font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                tab === name ? "bg-muted" : "text-muted-foreground"
              )}
            >
              {name === "changes"
                ? "Changes"
                : name === "history"
                  ? "History"
                  : "Stash"}
              {(name === "changes" || (name === "stash" && stash.stashes)) && (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {name === "changes"
                    ? changes.files.length
                    : stash.stashes?.stashes.length}
                </span>
              )}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close changes"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>

      <div
        id="panel-tabpanel"
        role="tabpanel"
        aria-labelledby={`panel-tab-${tab}`}
        className="flex min-h-0 flex-1 flex-col"
      >
        {tab === "history" ? (
          <HistoryTab {...history} changes={changes} />
        ) : tab === "stash" ? (
          <StashTab {...stash} locked={locked} />
        ) : changes.files.length === 0 ? (
          <>
            <p className="p-3 text-muted-foreground">
              No changes since the last commit. Files the agent changes show up
              here as it works.
            </p>
            <CommitNote commit={commit} />
          </>
        ) : (
          <>
            <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-1 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={allTicked}
                ref={(el) => {
                  if (el) el.indeterminate = !allTicked && ticked.length > 0
                }}
                onChange={tickAll}
                className="size-3.5 cursor-pointer accent-foreground"
              />
              {ticked.length} of {changes.files.length} selected for commit
            </label>
            <ul className="max-h-[35%] shrink-0 overflow-y-auto border-b p-1">
              {changes.files.map((f) => (
                <FileRow
                  key={f.path}
                  file={f}
                  selected={f.path === path}
                  ticked={!unticked.has(f.path)}
                  touchedAt={touched[f.path]}
                  onSelect={() => setSelected(f.path)}
                  onTick={() => tick(f.path)}
                />
              ))}
              {changes.truncated && (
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
              {!shown?.partial && (whole || folds) && (
                <WholeFileToggle whole={whole} onChange={setWhole} />
              )}
            </div>
            <div
              ref={scroller}
              className="relative min-h-0 flex-1 overflow-auto"
            >
              {!shown ? (
                <p className="p-3 text-muted-foreground">Loading…</p>
              ) : shown.error ? (
                <p role="alert" className="p-3 text-destructive">
                  {shown.error}
                </p>
              ) : shown.binary ? (
                <p className="p-3 text-muted-foreground">Binary file.</p>
              ) : lines.length === 0 ? (
                <p className="p-3 text-muted-foreground">
                  No lines to show (for example, an empty file).
                </p>
              ) : (
                <DiffView
                  lines={lines}
                  path={path}
                  context={whole ? null : DIFF_CONTEXT}
                />
              )}
            </div>
            <form
              className="flex flex-col gap-2 border-t p-2"
              onSubmit={(event) => {
                event.preventDefault()
                submit()
              }}
            >
              <Textarea
                aria-label="Commit message"
                placeholder={
                  writeState === "writing"
                    ? "The agent is writing a message…"
                    : "Commit message"
                }
                // Not while the agent writes it: its message would come in under the user's hands.
                disabled={writeState === "writing"}
                rows={2}
                value={message}
                onChange={(event) => {
                  setTyped(event.target.value)
                  onCommitEdit()
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.metaKey || event.ctrlKey)
                  ) {
                    event.preventDefault()
                    submit()
                  }
                }}
                className="max-h-32 min-h-14 resize-none text-sm"
              />
              {writeState === "missing" && (
                <p className="text-xs text-muted-foreground">
                  The agent's reply had no commit message block. Copy it from
                  the chat.
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!canWrite}
                  title="Ask the agent, in the chat, to write a message for the ticked files"
                  onClick={write}
                >
                  {writeState === "writing" ? (
                    <Spinner
                      className="motion-reduce:animate-none"
                      aria-hidden
                    />
                  ) : (
                    <SparklesIcon aria-hidden />
                  )}
                  {writeState === "writing" ? "Writing…" : "Write message"}
                </Button>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!canStash}
                    title="Put the ticked files aside (in Stash); the message above names the stash, if there is one"
                    onClick={stashTicked}
                  >
                    <ArchiveIcon aria-hidden />
                    Stash
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!canCommit}
                    title={locked ? "Wait for the reply to finish" : undefined}
                  >
                    {commit.status === "committing"
                      ? "Committing…"
                      : `Commit ${ticked.length} file${ticked.length === 1 ? "" : "s"}`}
                  </Button>
                </div>
              </div>
            </form>
            <CommitNote commit={commit} />
          </>
        )}
      </div>
    </section>
  )
}
