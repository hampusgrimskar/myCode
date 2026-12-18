import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArchiveIcon, ChevronRightIcon, Undo2Icon, WandSparklesIcon } from "lucide-react"

import { STATUS } from "@/components/change-status"
import { HistoryTab, type HistoryProps } from "@/components/history-tab"
import { StashTab, type StashProps } from "@/components/stash-tab"
import { SplitHandle, useStoredSplit } from "@/components/resize-handle"
import { SyncButtons, SyncNote } from "@/components/sync-buttons"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type {
  ChangedFile,
  ChangesInfo,
  CommitInfo,
  CommitPart,
  DiscardInfo,
  SyncInfo,
  SyncResultInfo,
} from "@/lib/agent"
import { pickOf, selected as selectedFiles, toggleAll, toggleFile, type CommitSelection } from "@/lib/commit-selection"
import { cn } from "@/lib/utils"

/** The parts of the Git view that fold. */
type Section = "changes" | "stash" | "history"

/** A part of the Git view: a heading that folds it, its count, and what it holds. */
function GitSection({
  name,
  count,
  open,
  onToggle,
  actions,
  className,
  children,
}: {
  name: string
  count?: number
  open: boolean
  onToggle: () => void
  /** On the heading's right (the select-all box). */
  actions?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section aria-label={name} className={cn("flex min-h-0 flex-col", className)}>
      <h3 className="flex h-7 shrink-0 items-center gap-1 border-b pr-2 pl-1 text-xs font-medium text-muted-foreground">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-0.5 text-left uppercase tracking-wide outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-90")}
          />
          {name}
          {count !== undefined && (
            <span className="ml-1 rounded-full bg-muted px-1.5 font-mono text-[10px] leading-4 normal-case">{count}</span>
          )}
        </button>
        {open && actions}
      </h3>
      {open && children}
    </section>
  )
}

function FileRow({
  file,
  shown,
  ticked,
  partial,
  touchedAt,
  locked,
  confirming,
  onOpen,
  onTick,
  onAskDiscard,
  onDiscard,
  onCancelDiscard,
}: {
  file: ChangedFile
  /** Its diff is the one shown in a tab now. */
  shown: boolean
  /** Part of the next commit. */
  ticked: boolean
  /** Only some of its blocks of changes are (ticked in its diff). */
  partial: boolean
  /** When the file last changed in front of the user; the row flashes then. */
  touchedAt: number | undefined
  /** A reply is running (or a session starting): no discarding. */
  locked: boolean
  /** The discard button was pressed once: it now asks to be pressed again. */
  confirming: boolean
  /** Opens its diff in a tab (keep: a tab of its own, not the preview one). */
  onOpen: (keep: boolean) => void
  onTick: () => void
  onAskDiscard: () => void
  onDiscard: () => void
  onCancelDiscard: () => void
}) {
  const status = STATUS[file.status]
  const slash = file.path.lastIndexOf("/")
  const name = file.path.slice(slash + 1)
  const dir = slash < 0 ? "" : file.path.slice(0, slash)
  const isNew = file.status === "?" || file.status === "A"
  return (
    <li className="group flex items-center gap-1">
      <input
        type="checkbox"
        aria-label={`Commit ${file.path}`}
        checked={ticked}
        ref={(el) => {
          if (el) el.indeterminate = partial
        }}
        title={partial ? "Some of its changes are ticked (in its diff). Tick to take all." : undefined}
        onChange={onTick}
        className="ml-1.5 size-3.5 shrink-0 cursor-pointer accent-foreground"
      />
      <button
        // A new key restarts the flash each time the file changes again.
        key={touchedAt}
        type="button"
        title={`${status.label}: ${file.path}. Click for its diff; double-click to keep the tab.`}
        aria-current={shown ? "true" : undefined}
        onClick={() => onOpen(false)}
        onDoubleClick={() => onOpen(true)}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
          shown && "bg-muted",
          touchedAt !== undefined && "change-flash"
        )}
      >
        <span className={cn("w-3 shrink-0 text-center font-mono text-xs font-medium", status.className)}>{status.letter}</span>
        <span className="min-w-0 flex-1 truncate">
          <span className={cn(shown && "font-medium")}>{name}</span>
          {dir && <span className="ml-2 text-xs text-muted-foreground">{dir}</span>}
        </span>
        <span className="shrink-0 font-mono text-xs">
          {file.added === null ? (
            <span className="text-muted-foreground">binary</span>
          ) : (
            <>
              {file.added > 0 && <span className="text-green-600 dark:text-green-400">+{file.added}</span>}
              {file.added > 0 && file.removed ? " " : ""}
              {file.removed ? <span className="text-red-600 dark:text-red-400">−{file.removed}</span> : null}
            </>
          )}
        </span>
      </button>
      {/* Throwing changes away cannot be undone: the first press asks, the second discards. */}
      {confirming ? (
        <Button
          type="button"
          size="xs"
          variant="destructive"
          autoFocus
          disabled={locked}
          title={isNew ? "Delete this new file. This cannot be undone." : "Put the file back as it was in the last commit. This cannot be undone."}
          onClick={onDiscard}
          onBlur={onCancelDiscard}
          onKeyDown={(event) => {
            if (event.key === "Escape") onCancelDiscard()
          }}
          className="shrink-0"
        >
          {isNew ? "Delete?" : "Discard?"}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={locked}
          aria-label={`Discard changes in ${file.path}`}
          title={locked ? "Wait for the reply to finish" : isNew ? "Delete this new file" : "Discard the changes in this file"}
          onClick={onAskDiscard}
          className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
        >
          <Undo2Icon />
        </Button>
      )}
    </li>
  )
}

interface ChangesPanelProps {
  changes: ChangesInfo
  /** When each file last changed (ms), for the flash. */
  touched: Record<string, number>
  /** The last commit made from here. */
  commit: CommitInfo
  /** A reply is running (or a session starting): committing waits. */
  locked: boolean
  /** The commit message the agent wrote in the chat when asked (null: none yet). */
  writtenMessage: string | null
  /** The agent was asked for a message: at work, done, or its reply had none. */
  writeState: "idle" | "writing" | "done" | "missing"
  /** What the next commit takes (kept by App: a diff tab ticks blocks of changes too). */
  selection: CommitSelection
  onSelection: (next: CommitSelection) => void
  /** Opens a changed file's diff in a tab (keep: a tab of its own, not the preview one). */
  onOpenFile: (path: string, keep: boolean) => void
  /** The changed file whose diff is shown in a tab now, if any. */
  shown: string | null
  /** Asks the agent, in the chat, to write the commit message for these files. */
  onWriteMessage: (files: ChangedFile[]) => void
  /** Commits exactly these files (parts: only some blocks of changes of these). */
  onCommit: (files: string[], message: string, parts: CommitPart[]) => void
  /** The user is writing the next message: forget the result of the last commit. */
  onCommitEdit: () => void
  history: HistoryProps
  stash: StashProps
  /** A stash, apply, pop or drop is under way. */
  stashing: boolean
  /** Stashes exactly these files, under this message (may be empty). */
  onStash: (files: string[], message: string) => void
  /** The repository picker, when the conversation has several (shown in the header). */
  repo?: ReactNode
  /** The last discard and how it went. */
  discard: DiscardInfo
  /** Throws away the changes of these files (new ones are deleted). */
  onDiscard: (files: string[]) => void
  /** Forget the result of the last discard. */
  onDiscardClear: () => void
  /** Fetch / pull / push for the header (info null: not on a branch). */
  sync: {
    info: SyncInfo | null
    result: SyncResultInfo
    disabled: boolean
    onSync: (action: "fetch" | "pull" | "push") => void
    onClear: () => void
  }
}

/** How the last commit went. */
function CommitNote({ commit }: { commit: CommitInfo }) {
  if (commit.status === "done") {
    return (
      <p role="status" className="px-3 py-1.5 text-xs text-green-700 dark:text-green-400">
        Committed <span className="font-mono">{commit.hash}</span> {commit.subject}
      </p>
    )
  }
  if (commit.status === "error") {
    return (
      <pre role="alert" className="max-h-28 overflow-auto px-3 py-1.5 text-xs whitespace-pre-wrap text-destructive">
        {commit.error}
      </pre>
    )
  }
  return null
}

/** Which sections are folded, for the window. */
const FOLDED_KEY = "tango.gitFolded"
function readFolded(): Section[] {
  try {
    const value = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "null")
    if (Array.isArray(value)) return value.filter((v): v is Section => v === "changes" || v === "stash" || v === "history")
  } catch {
    // The default.
  }
  return ["stash"]
}

/**
 * The Git view of the side panel, in one column as in VS Code: the commit message and buttons,
 * the changed files (ticked ones go into the commit; a click opens a file's diff in a tab), the
 * stashes (folded at first) and the history below them. The changes and the history share the
 * height; a bar between them moves the line.
 */
export function ChangesPanel({
  changes,
  touched,
  commit,
  locked,
  writtenMessage,
  writeState,
  selection,
  onSelection,
  onOpenFile,
  shown,
  onWriteMessage,
  onCommit,
  onCommitEdit,
  history,
  stash,
  stashing,
  onStash,
  repo,
  sync,
  discard,
  onDiscard,
  onDiscardClear,
}: ChangesPanelProps) {
  // The stashes (for their count): read again when the files change, which a stash, apply or pop does.
  const { onRequestStashes } = stash
  useEffect(() => {
    onRequestStashes()
  }, [changes, onRequestStashes])
  const [folded, setFolded] = useState<Section[]>(readFolded)
  const toggleSection = (section: Section) =>
    setFolded((prev) => {
      const next = prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section]
      localStorage.setItem(FOLDED_KEY, JSON.stringify(next))
      return next
    })
  const isOpen = (section: Section) => !folded.includes(section)
  // The file whose discard button was pressed once (it asks to be pressed again).
  const [confirmDiscard, setConfirmDiscard] = useState<string | null>(null)
  // The message field shows what the user typed, else what the agent wrote in the chat.
  const [typed, setTyped] = useState<string | null>(null)
  const message = typed ?? writtenMessage ?? ""
  const { ticked, parts, all: allTicked } = selectedFiles(selection, changes.files)
  const canCommit = !locked && commit.status !== "committing" && ticked.length > 0 && message.trim() !== ""
  const submit = () => {
    if (!canCommit) return
    setTyped(message) // kept if the commit fails
    onCommit(ticked, message, parts)
  }
  // The agent writes the message in the chat; it then shows in the field (unless the user typed).
  const canWrite = !locked && commit.status !== "committing" && ticked.length > 0
  const write = () => {
    if (!canWrite) return
    setTyped(null)
    onWriteMessage(changes.files.filter((f) => !selection.unticked.has(f.path)))
  }
  // A stash takes whole files.
  const canStash = !locked && !stashing && commit.status !== "committing" && ticked.length > 0 && parts.length === 0

  // The changes' share of the height above the history (while both are open).
  const area = useRef<HTMLDivElement>(null)
  const [split, setSplit, storeSplit] = useStoredSplit("tango.gitViewSplit", 0.5, 0.15, 0.85)
  const bothOpen = (isOpen("changes") || isOpen("stash")) && isOpen("history")

  return (
    <section aria-label="Git" className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background">
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b py-1 pr-1 pl-1.5">
        <div className="flex min-w-0 items-center gap-2">{repo}</div>
        <div className="ml-auto flex items-center gap-0.5">
          {sync.info && <SyncButtons sync={sync.info} result={sync.result} disabled={sync.disabled} onSync={sync.onSync} />}
        </div>
      </header>
      {/* What git said to the last fetch, pull or push. */}
      {(sync.result.status === "done" || sync.result.status === "error") && (
        <div className="border-b px-3 py-1">
          <SyncNote result={sync.result} onClear={sync.onClear} />
        </div>
      )}
      {/* The commit form: as in VS Code, above the files it commits. */}
      <form
        className="flex shrink-0 flex-col gap-1.5 border-b p-2"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Textarea
          aria-label="Commit message"
          placeholder={writeState === "writing" ? "The agent is writing a message…" : "Message (⌘Enter to commit)"}
          // Not while the agent writes it: its message would come in under the user's hands.
          disabled={writeState === "writing"}
          rows={2}
          value={message}
          onChange={(event) => {
            setTyped(event.target.value)
            onCommitEdit()
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              submit()
            }
          }}
          className="max-h-32 min-h-14 resize-none text-sm"
        />
        {writeState === "missing" && (
          <p className="text-xs text-muted-foreground">The agent's reply had no commit message block. Copy it from the chat.</p>
        )}
        <div className="flex items-center gap-1">
          <Button
            type="submit"
            size="sm"
            disabled={!canCommit}
            className="min-w-0 flex-1"
            title={locked ? "Wait for the reply to finish" : undefined}
          >
            <span className="truncate">
              {commit.status === "committing"
                ? "Committing…"
                : `Commit ${ticked.length} file${ticked.length === 1 ? "" : "s"}${parts.length > 0 ? ` (${parts.length} in part)` : ""}`}
            </span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={!canWrite}
            aria-label="Generate message"
            className="text-muted-foreground hover:text-foreground"
            title="Ask the agent, in the chat, to write a message for the ticked files"
            onClick={write}
          >
            {writeState === "writing" ? <Spinner className="motion-reduce:animate-none" aria-hidden /> : <WandSparklesIcon aria-hidden />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={!canStash}
            aria-label="Stash"
            className="text-muted-foreground hover:text-foreground"
            title={
              parts.length > 0
                ? "A stash takes whole files: tick all changes of the files to stash"
                : "Put the ticked files aside (in Stash); the message above names the stash, if there is one"
            }
            onClick={() => canStash && onStash(ticked, message)}
          >
            <ArchiveIcon aria-hidden />
          </Button>
        </div>
      </form>
      <CommitNote commit={commit} />
      <div ref={area} className="flex min-h-0 flex-1 flex-col">
        <div
          style={bothOpen ? { maxHeight: `${split * 100}%` } : undefined}
          className={cn("flex min-h-0 flex-col overflow-y-auto", !isOpen("history") && "flex-1")}
        >
          <GitSection
            name="Changes"
            count={changes.files.length}
            open={isOpen("changes")}
            onToggle={() => toggleSection("changes")}
            actions={
              changes.files.length > 0 && (
                <input
                  type="checkbox"
                  aria-label={allTicked ? "Untick all files" : "Tick all files"}
                  title={`${ticked.length} of ${changes.files.length} ticked for the commit`}
                  checked={allTicked}
                  ref={(el) => {
                    if (el) el.indeterminate = !allTicked && ticked.length > 0
                  }}
                  onChange={() => onSelection(toggleAll(selection, changes.files))}
                  className="size-3.5 shrink-0 cursor-pointer accent-foreground"
                />
              )
            }
          >
            {changes.files.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">No changes since the last commit.</p>
            ) : (
              <ul aria-label="Changed files" className="p-1">
                {changes.files.map((f) => (
                  <FileRow
                    key={f.path}
                    file={f}
                    shown={f.path === shown}
                    ticked={!selection.unticked.has(f.path)}
                    partial={!selection.unticked.has(f.path) && pickOf(selection, f) !== null}
                    touchedAt={touched[f.path]}
                    locked={locked || discard.status === "working"}
                    confirming={confirmDiscard === f.path}
                    onOpen={(keep) => onOpenFile(f.path, keep)}
                    onTick={() => onSelection(toggleFile(selection, f))}
                    onAskDiscard={() => {
                      onDiscardClear()
                      setConfirmDiscard(f.path)
                    }}
                    onDiscard={() => {
                      setConfirmDiscard(null)
                      onDiscard([f.path])
                    }}
                    onCancelDiscard={() => setConfirmDiscard(null)}
                  />
                ))}
                {changes.truncated && <li className="px-2 py-1 text-xs text-muted-foreground">Only the first files are listed.</li>}
              </ul>
            )}
            {discard.status === "error" && (
              <p role="alert" className="px-3 py-1 text-xs whitespace-pre-wrap text-destructive">
                Could not discard: {discard.error}
              </p>
            )}
          </GitSection>
          <GitSection
            name="Stash"
            count={stash.stashes?.stashes.length}
            open={isOpen("stash")}
            onToggle={() => toggleSection("stash")}
          >
            <StashTab {...stash} locked={locked} />
          </GitSection>
        </div>
        {bothOpen && (
          <SplitHandle
            label="Resize the changes and the history"
            fraction={split}
            min={0.15}
            max={0.85}
            container={() => area.current}
            onChange={setSplit}
            onDone={storeSplit}
          />
        )}
        <GitSection
          name="History"
          open={isOpen("history")}
          onToggle={() => toggleSection("history")}
          className={cn(isOpen("history") && "flex-1")}
        >
          <HistoryTab {...history} changes={changes} />
        </GitSection>
      </div>
    </section>
  )
}
