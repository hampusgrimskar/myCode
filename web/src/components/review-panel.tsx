import { useEffect, useMemo, useRef, useState } from "react"
import { ChevronRightIcon, GitCommitHorizontalIcon } from "lucide-react"

import { STATUS } from "@/components/change-status"
import { ChangeNav, DIFF_CONTEXT, DiffView, parseDiff, SideBySideToggle, useSideBySide } from "@/components/diff-view"
import { Button } from "@/components/ui/button"
import {
  fileKey,
  type ChangedFile,
  type ChatEntry,
  type FileDiffInfo,
  type RepoInfo,
  type SeenChange,
  type Subagent,
} from "@/lib/agent"
import { changeOrigins, originOf, turnLabel, type ChangeOrigin, type Origins } from "@/lib/change-origin"
import { cn } from "@/lib/utils"

/** Changes when the file does (a "viewed" tick is for the file as it was then). */
const signatureOf = (f: ChangedFile) => `${f.status}:${f.added}:${f.removed}:${f.mtime}`

/** Start loading a diff this far before it scrolls into view. */
const PRELOAD_MARGIN = "800px"

interface ReviewPanelProps {
  /** The Git panel's header (tabs, close). */
  header: React.ReactNode
  repos: RepoInfo[]
  cwd: string | null
  entries: ChatEntry[]
  subagents: Record<string, Subagent>
  running: boolean
  /** By fileKey. */
  diffs: Record<string, FileDiffInfo>
  seen: Record<string, SeenChange>
  onRequestDiff: (repo: string, path: string) => void
  /** Opens the Commit tab for this repository. */
  onCommit: (root: string) => void
}

/**
 * The Review tab: every changed file of every repository of the conversation as one list of
 * diffs, each with who changed it (which turn of the agent, or not this conversation) and a
 * "Viewed" tick that folds it away until it changes again.
 */
export function ReviewPanel({
  header,
  repos,
  cwd,
  entries,
  subagents,
  running,
  diffs,
  seen,
  onRequestDiff,
  onCommit,
}: ReviewPanelProps) {
  const origins = useMemo(() => changeOrigins(entries, subagents, cwd), [entries, subagents, cwd])
  const turns = origins.prompts.length
  // fileKey -> the file's signature when it was ticked.
  const [viewed, setViewed] = useState<Record<string, string>>({})
  // Files opened or folded by hand; the rest start folded, so the tab opens as an overview.
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const [split, setSplit] = useSideBySide()
  const scroller = useRef<HTMLDivElement>(null)

  const all = repos.flatMap((repo) => repo.changes.map((file) => ({ repo, file, key: fileKey(repo.root, file.path) })))
  const isViewed = (key: string, file: ChangedFile) => viewed[key] === signatureOf(file)
  const viewedCount = all.filter(({ key, file }) => isViewed(key, file)).length
  const added = repos.reduce((sum, repo) => sum + repo.added, 0)
  const removed = repos.reduce((sum, repo) => sum + repo.removed, 0)

  const toggleViewed = (key: string, file: ChangedFile) => {
    const now = !isViewed(key, file)
    setViewed((prev) => ({ ...prev, [key]: now ? signatureOf(file) : "" }))
    // Ticked: folded away (unticked, it stays as it is).
    if (now) setFolded((prev) => ({ ...prev, [key]: true }))
    if (now) {
      // Keeps the next file's header where this one was.
      const el = document.getElementById(`review-${key}`)
      const box = scroller.current
      if (el && box && el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop
    }
  }
  const nextUnviewed = () => {
    const next = all.find(({ key, file }) => !isViewed(key, file))
    if (!next) return
    // Opened, so the jump lands on its diff.
    setFolded((prev) => ({ ...prev, [next.key]: false }))
    const el = document.getElementById(`review-${next.key}`)
    if (el && scroller.current) scroller.current.scrollTop = el.offsetTop - 32
  }


  return (
    <section
      aria-label="Review"
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      {header}
      <div className="border-b px-3 pt-1.5 pb-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="min-w-0 truncate text-muted-foreground">
            {all.length} file{all.length === 1 ? "" : "s"}
            {repos.length > 1 && ` in ${repos.filter((r) => r.files > 0).length} of ${repos.length} repos`}
            {added > 0 && <span className="ml-2 font-mono text-green-600 dark:text-green-400">+{added}</span>}
            {removed > 0 && <span className="ml-1 font-mono text-red-600 dark:text-red-400">−{removed}</span>}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground">
            {all.length > 0 && (
              <button
                type="button"
                onClick={nextUnviewed}
                disabled={viewedCount === all.length}
                className="rounded px-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                title="Go to the first file not marked as viewed"
              >
                {viewedCount} of {all.length} viewed
              </button>
            )}
            <SideBySideToggle split={split} onChange={setSplit} />
            <ChangeNav scroller={scroller} />
          </span>
        </div>
        {all.length > 0 && (
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full bg-foreground/70 transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${(viewedCount / all.length) * 100}%` }}
            />
          </div>
        )}
      </div>
      <div
        id="panel-tabpanel"
        role="tabpanel"
        aria-labelledby="panel-tab-review"
        ref={scroller}
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        {all.length === 0 && (
          <p className="p-3 text-muted-foreground">
            No uncommitted changes{repos.length > 1 ? ` in ${repos.length} repositories` : ""}. Files
            the agent changes show up here as it works.
          </p>
        )}
        {repos.map((repo) =>
          repo.files === 0 ? null : (
            <div key={repo.root}>
              <div
                className="sticky top-0 z-20 flex h-8 items-center gap-2 border-b bg-muted/80 px-3 backdrop-blur"
                title={repo.root}
              >
                <span className="min-w-0 truncate font-medium">{repo.name}</span>
                {repo.branch && <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{repo.branch}</span>}
                <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                  {repo.files}
                  {repo.truncated ? "+" : ""} file{repo.files === 1 ? "" : "s"}
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => onCommit(repo.root)}
                  title={`Commit, stash or discard changes of ${repo.name}`}
                >
                  <GitCommitHorizontalIcon aria-hidden />
                  Commit…
                </Button>
              </div>
              {repo.truncated && (
                <p className="border-b px-3 py-1 text-xs text-muted-foreground">Only the first files are listed.</p>
              )}
              {repo.changes.map((file) => {
                const key = fileKey(repo.root, file.path)
                const done = isViewed(key, file)
                return (
                  <FileReview
                    key={key}
                    id={`review-${key}`}
                    root={repo.root}
                    file={file}
                    origin={originOf(origins, `${repo.root}/${file.path}`, seen[key])}
                    origins={origins}
                    turns={turns}
                    running={running}
                    viewed={done}
                    folded={folded[key] ?? true}
                    split={split}
                    diff={diffs[key]}
                    scroller={scroller}
                    onToggleViewed={() => toggleViewed(key, file)}
                    onToggleFold={() => setFolded((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }))}
                    onRequestDiff={onRequestDiff}
                  />
                )
              })}
            </div>
          )
        )}
        {repos.some((repo) => repo.files === 0) && all.length > 0 && (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            No changes in {repos.filter((repo) => repo.files === 0).map((repo) => repo.name).join(", ")}.
          </p>
        )}
      </div>
    </section>
  )
}

/** Who changed the file: a tag with the turn, its prompt and tool calls in the tooltip. */
function OriginTag({
  origin,
  origins,
  turns,
  running,
}: {
  origin: ChangeOrigin | null
  origins: Origins
  turns: number
  running: boolean
}) {
  if (!origin) {
    return (
      <span
        className="shrink-0 rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground"
        title="No tool call of this conversation changed this file, and MyCode did not see it change while the agent replied: you, another program, or an earlier session changed it."
      >
        not this chat
      </span>
    )
  }
  const label = turnLabel(origin.turn, turns, running)
  const now = running && origin.turn === turns
  const prompt = origins.prompts[origin.turn - 1]?.replace(/\s+/g, " ").trim()
  const lines = [
    prompt ? `Prompt: ${prompt.length > 100 ? `${prompt.slice(0, 100)}…` : prompt}` : `Turn ${origin.turn}`,
    ...(origin.tools.length > 0 ? origin.tools.slice(0, 6) : ["Changed while the agent ran a command"]),
  ]
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-1.5 text-[11px]",
        now
          ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
          : "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
        (origin.live || now) && "animate-pulse motion-reduce:animate-none"
      )}
      title={lines.join("\n")}
    >
      {label}
    </span>
  )
}

function FileReview({
  id,
  root,
  file,
  origin,
  origins,
  turns,
  running,
  viewed,
  folded,
  split,
  diff,
  scroller,
  onToggleViewed,
  onToggleFold,
  onRequestDiff,
}: {
  id: string
  root: string
  file: ChangedFile
  origin: ChangeOrigin | null
  origins: Origins
  turns: number
  running: boolean
  viewed: boolean
  folded: boolean
  split: boolean
  diff: FileDiffInfo | undefined
  scroller: React.RefObject<HTMLDivElement | null>
  onToggleViewed: () => void
  onToggleFold: () => void
  onRequestDiff: (repo: string, path: string) => void
}) {
  const status = STATUS[file.status]
  const slash = file.path.lastIndexOf("/")
  const name = file.path.slice(slash + 1)
  const dir = slash < 0 ? "" : file.path.slice(0, slash)
  const signature = signatureOf(file)

  // The diff is asked for once the file is near the view (and open), and again when it changes.
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: scroller.current,
      rootMargin: PRELOAD_MARGIN,
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [scroller])
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (folded || !near || asked.current === signature) return
    asked.current = signature
    onRequestDiff(root, file.path)
  }, [folded, near, signature, root, file.path, onRequestDiff])

  const lines = useMemo(() => (diff && !diff.error ? parseDiff(diff.text) : []), [diff])

  return (
    <div ref={box} id={id} className="border-b">
      <div className="sticky top-8 z-10 flex items-center gap-1.5 bg-background py-1 pr-2 pl-1">
        <button
          type="button"
          aria-expanded={!folded}
          aria-label={folded ? `Show the diff of ${file.path}` : `Fold the diff of ${file.path}`}
          onClick={onToggleFold}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-0.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", !folded && "rotate-90")}
          />
          <span className={cn("w-3 shrink-0 text-center font-mono text-xs font-medium", status.className)} title={status.label}>
            {status.letter}
          </span>
          <span className={cn("min-w-0 truncate", viewed && "text-muted-foreground")} title={file.path}>
            <span className="font-medium">{name}</span>
            {dir && <span className="ml-2 text-xs text-muted-foreground">{dir}</span>}
          </span>
        </button>
        <OriginTag origin={origin} origins={origins} turns={turns} running={running} />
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
        <label className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1 text-xs text-muted-foreground hover:text-foreground">
          <input
            type="checkbox"
            checked={viewed}
            onChange={onToggleViewed}
            className="size-3.5 cursor-pointer accent-foreground"
          />
          Viewed
        </label>
      </div>
      {!folded && (
        <div className="pb-1">
          {!diff ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">Loading…</p>
          ) : diff.error ? (
            <p role="alert" className="px-3 py-2 text-xs text-destructive">
              {diff.error}
            </p>
          ) : diff.binary ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">Binary file.</p>
          ) : lines.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">No lines to show (for example, an empty file).</p>
          ) : (
            <DiffView lines={lines} path={file.path} context={DIFF_CONTEXT} split={split} wrap />
          )}
        </div>
      )}
    </div>
  )
}

