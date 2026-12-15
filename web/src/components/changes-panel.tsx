import { useEffect, useMemo, useRef, useState } from "react"
import { ArchiveIcon, GitCommitHorizontalIcon, HistoryIcon, Undo2Icon, WandSparklesIcon, XIcon } from "lucide-react"

import { STATUS } from "@/components/change-status"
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
import { HistoryTab, type HistoryProps } from "@/components/history-tab"
import { StashTab, type StashProps } from "@/components/stash-tab"
import { SplitHandle, useStoredSplit } from "@/components/resize-handle"
import { SyncButtons, SyncNote } from "@/components/sync-buttons"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type {
  ChangedFile,
  ChangesInfo,
  CommitInfo,
  CommitPart,
  DiscardInfo,
  FileDiffInfo,
  SyncInfo,
  SyncResultInfo,
} from "@/lib/agent"
import { cn } from "@/lib/utils"

/** Changes when the file does: its state in the list, and when it was last written. */
const signatureOf = (f: ChangedFile) =>
  `${f.status}:${f.added}:${f.removed}:${f.mtime}`

/** The tabs of the Git panel; each works on the repository of the picker. */
export type GitTab = "changes" | "history" | "stash"

const TAB_NAMES: Record<GitTab, string> = {
  changes: "Commit",
  history: "History",
  stash: "Stash",
}

/** The tabs' icons; the name is in a tooltip. */
const TAB_ICONS: Record<GitTab, typeof HistoryIcon> = {
  changes: GitCommitHorizontalIcon,
  history: HistoryIcon,
  stash: ArchiveIcon,
}

/**
 * The Git panel's header: the repository picker (when there are several), the tabs (with counts
 * where known), `children` (fetch / pull / push) and the close button. The tabs are icons.
 */
function GitPanelHeader({
  tab,
  onTab,
  counts,
  repo,
  onClose,
  children,
}: {
  tab: GitTab
  onTab: (tab: GitTab) => void
  counts: Partial<Record<GitTab, number | undefined>>
  repo?: React.ReactNode
  onClose: () => void
  children?: React.ReactNode
}) {
  return (
    <header className="@container flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b py-1 pr-1 pl-1.5">
      {repo && (
        <div className="flex items-center gap-2">
          {repo}
          <div aria-hidden className="h-4 w-px bg-border" />
        </div>
      )}
      <div role="tablist" aria-label="Panel" className="flex gap-1">
        {(Object.keys(TAB_NAMES) as GitTab[]).map((name) => {
          const Icon = TAB_ICONS[name]
          return (
            <Tooltip key={name}>
              <TooltipTrigger
                delay={300}
                render={
                  <button
                    type="button"
                    role="tab"
                    id={`panel-tab-${name}`}
                    aria-selected={tab === name}
                    aria-controls="panel-tabpanel"
                    onClick={() => onTab(name)}
                    className={cn(
                      "flex h-7 items-center rounded-md px-2 font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                      tab === name ? "bg-muted" : "text-muted-foreground"
                    )}
                  />
                }
              >
                <Icon aria-hidden className="size-4" />
                <span className="sr-only">{TAB_NAMES[name]}</span>
                {counts[name] !== undefined && (
                  <span className="ml-1.5 font-normal text-muted-foreground">{counts[name]}</span>
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">{TAB_NAMES[name]}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>
      <div className="ml-auto flex items-center gap-0.5">
        {children}
        <Button variant="ghost" size="icon-sm" aria-label="Close the Git panel" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
    </header>
  )
}

/** The blocks of changes of a file that are ticked, when not all of them are. */
interface BlockPick {
  /** The file's signature when they were ticked. */
  signature: string
  /** How many blocks the file had then. */
  total: number
  ticked: number[]
}

function FileRow({
  file,
  selected,
  ticked,
  partial,
  touchedAt,
  locked,
  confirming,
  onSelect,
  onTick,
  onAskDiscard,
  onDiscard,
  onCancelDiscard,
}: {
  file: ChangedFile
  selected: boolean
  /** Part of the next commit. */
  ticked: boolean
  /** Only some of its blocks of changes are (ticked in the diff). */
  partial: boolean
  /** When the file last changed in front of the user; the row flashes then. */
  touchedAt: number | undefined
  /** A reply is running (or a session starting): no discarding. */
  locked: boolean
  /** The discard button was pressed once: it now asks to be pressed again. */
  confirming: boolean
  onSelect: () => void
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
        title={partial ? "Some of its changes are ticked (in the diff). Tick to take all." : undefined}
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
      {/* Throwing changes away cannot be undone: the first press asks, the second discards. */}
      {confirming ? (
        <Button
          type="button"
          size="xs"
          variant="destructive"
          autoFocus
          disabled={locked}
          title={
            isNew
              ? "Delete this new file. This cannot be undone."
              : "Put the file back as it was in the last commit. This cannot be undone."
          }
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
  onClose: () => void
  /** The repository picker, when the conversation has several (shown in the header). */
  repo?: React.ReactNode
  /** The tab shown. */
  tab: GitTab
  onTab: (tab: GitTab) => void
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
  repo,
  tab,
  onTab,
  sync,
  discard,
  onDiscard,
  onDiscardClear,
}: ChangesPanelProps) {
  // The list of stashes (for the tab's count): read again when the files change, which a stash,
  // apply or pop does.
  const { onRequestStashes } = stash
  useEffect(() => {
    onRequestStashes()
  }, [changes, onRequestStashes])
  const [selected, setSelected] = useState<string | null>(null)
  // The file whose discard button was pressed once (it asks to be pressed again).
  const [confirmDiscard, setConfirmDiscard] = useState<string | null>(null)
  // What goes into the next commit: everything, except what the user unticked.
  const [unticked, setUntickedState] = useState<Set<string>>(() => new Set())
  // Files of which only some blocks of changes are ticked, as of the file's state then (an edit
  // of the file since makes it count whole again).
  const [picks, setPicks] = useState<Record<string, BlockPick>>({})
  const pickOf = (f: ChangedFile) => {
    const pick = picks[f.path]
    return pick && pick.signature === signatureOf(f) ? pick : null
  }
  // The message field shows what the user typed, else what the agent wrote in the chat.
  const [typed, setTyped] = useState<string | null>(null)
  const message = typed ?? writtenMessage ?? ""
  const ticked = changes.files
    .filter((f) => !unticked.has(f.path))
    .map((f) => f.path)
  const parts: CommitPart[] = changes.files.flatMap((f) => {
    const pick = unticked.has(f.path) ? null : pickOf(f)
    return pick ? [{ path: f.path, blocks: pick.ticked, total: pick.total }] : []
  })
  const allTicked = ticked.length === changes.files.length && parts.length === 0
  const canCommit =
    !locked &&
    commit.status !== "committing" &&
    ticked.length > 0 &&
    message.trim() !== ""
  const submit = () => {
    if (!canCommit) return
    setTyped(message) // kept if the commit fails
    onCommit(ticked, message, parts)
  }
  // The agent writes the message in the chat; it then shows in the field (unless the user typed).
  const canWrite =
    !locked && commit.status !== "committing" && ticked.length > 0
  const write = () => {
    if (!canWrite) return
    setTyped(null)
    onWriteMessage(changes.files.filter((f) => !unticked.has(f.path)))
  }
  // A stash takes whole files.
  const canStash =
    !locked &&
    !stashing &&
    commit.status !== "committing" &&
    ticked.length > 0 &&
    parts.length === 0
  const stashTicked = () => {
    if (canStash) onStash(ticked, message)
  }
  const forgetPick = (path: string) =>
    setPicks((prev) => {
      if (!(path in prev)) return prev
      const next = { ...prev }
      delete next[path]
      return next
    })
  const tick = (path: string) => {
    const f = changes.files.find((candidate) => candidate.path === path)
    // Some blocks ticked: the file's box ticks all of them.
    if (f && !unticked.has(path) && pickOf(f)) {
      forgetPick(path)
      return
    }
    forgetPick(path)
    setUntickedState((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }
  const tickAll = () => {
    setPicks({})
    setUntickedState(
      allTicked ? new Set(changes.files.map((f) => f.path)) : new Set()
    )
  }
  const file =
    changes.files.find((f) => f.path === selected) ?? changes.files[0] ?? null
  const path = file?.path
  const signature = file ? signatureOf(file) : ""

  // The diff of the selected file, again each time the file changes.
  useEffect(() => {
    if (path) onRequestDiff(path)
  }, [path, signature, onRequestDiff])

  const shown = diff && diff.path === path ? diff : null
  const [whole, setWhole] = useWholeFile()
  const [split, setSplit] = useSideBySide()
  const [wrap, setWrap] = useWrap()
  const lines = useMemo(
    () => (shown && !shown.error ? parseDiff(shown.text) : []),
    [shown]
  )
  const folds = useMemo(() => hidesLines(lines, DIFF_CONTEXT), [lines])
  const total = useMemo(() => countBlocks(lines), [lines])
  // Blocks of changes can be ticked one by one in a modified file with more than one.
  const blockPicker: BlockPicker | undefined =
    file && shown && !shown.error && !shown.binary && file.status === "M" && total > 1
      ? {
          disabled: locked || commit.status === "committing",
          isTicked: (block) => {
            if (unticked.has(file.path)) return false
            const pick = pickOf(file)
            return pick ? pick.ticked.includes(block) : true
          },
          onToggle: (block) => {
            const current = new Set(
              unticked.has(file.path)
                ? []
                : (pickOf(file)?.ticked ?? Array.from({ length: total }, (_, i) => i))
            )
            if (current.has(block)) current.delete(block)
            else current.add(block)
            forgetPick(file.path)
            setUntickedState((prev) => {
              const next = new Set(prev)
              if (current.size === 0) next.add(file.path)
              else next.delete(file.path)
              return next
            })
            if (current.size > 0 && current.size < total) {
              setPicks((prev) => ({
                ...prev,
                [file.path]: {
                  signature: signatureOf(file),
                  total,
                  ticked: [...current].sort((a, b) => a - b),
                },
              }))
            }
          },
        }
      : undefined

  // The first change of a file comes into view when the file is opened (not on each update,
  // which would pull the view away from what is being read).
  const scroller = useRef<HTMLDivElement>(null)
  // The file list's share of the height above the commit form (at most; a short list takes less).
  const listArea = useRef<HTMLDivElement>(null)
  const [listSplit, setListSplit, storeListSplit] = useStoredSplit("my-code.commitFileList", 0.35, 0.08, 0.85)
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
      <GitPanelHeader
        tab={tab}
        onTab={onTab}
        counts={{ changes: changes.files.length, stash: stash.stashes?.stashes.length }}
        repo={repo}
        onClose={onClose}
      >
        {sync.info && (
          <SyncButtons
            sync={sync.info}
            result={sync.result}
            disabled={sync.disabled}
            onSync={sync.onSync}
          />
        )}
      </GitPanelHeader>
      {/* What git said to the last fetch, pull or push. */}
      {(sync.result.status === "done" || sync.result.status === "error") && (
        <div className="border-b px-3 py-1">
          <SyncNote result={sync.result} onClear={sync.onClear} />
        </div>
      )}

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
            <div ref={listArea} className="flex min-h-0 flex-1 flex-col">
              <ul
                aria-label="Files"
                style={{ maxHeight: `${listSplit * 100}%` }}
                className="shrink-0 overflow-y-auto p-1"
              >
                {changes.files.map((f) => (
                  <FileRow
                    key={f.path}
                    file={f}
                    selected={f.path === path}
                    ticked={!unticked.has(f.path)}
                    partial={!unticked.has(f.path) && pickOf(f) !== null}
                    touchedAt={touched[f.path]}
                    locked={locked || discard.status === "working"}
                    confirming={confirmDiscard === f.path}
                    onSelect={() => setSelected(f.path)}
                    onTick={() => tick(f.path)}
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
                {changes.truncated && (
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
                container={() => listArea.current}
                onChange={setListSplit}
                onDone={storeListSplit}
              />
              {discard.status === "error" && (
                <p
                  role="alert"
                  className="border-b px-3 py-1 text-xs whitespace-pre-wrap text-destructive"
                >
                  Could not discard: {discard.error}
                </p>
              )}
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
                    split={split}
                    wrap={wrap}
                    blocks={blockPicker}
                  />
                )}
              </div>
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
                  className="text-muted-foreground hover:text-foreground"
                  title="Ask the agent, in the chat, to write a message for the ticked files"
                  onClick={write}
                >
                  {writeState === "writing" ? (
                    <Spinner
                      className="motion-reduce:animate-none"
                      aria-hidden
                    />
                  ) : (
                    <WandSparklesIcon aria-hidden />
                  )}
                  {writeState === "writing" ? "Generating…" : "Generate message"}
                </Button>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={!canStash}
                    className="text-muted-foreground hover:text-foreground"
                    title={
                      parts.length > 0
                        ? "A stash takes whole files: tick all changes of the files to stash"
                        : "Put the ticked files aside (in Stash); the message above names the stash, if there is one"
                    }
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
                      : `Commit ${ticked.length} file${ticked.length === 1 ? "" : "s"}${parts.length > 0 ? ` (${parts.length} in part)` : ""}`}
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
