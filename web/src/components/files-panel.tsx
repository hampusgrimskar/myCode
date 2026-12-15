import { useEffect, useMemo, useState, type FormEvent } from "react"
import {
  AtSignIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  FilesIcon,
  FolderOpenIcon,
  PinIcon,
  PinOffIcon,
  XIcon,
} from "lucide-react"

import { HighlightedCode } from "@/components/highlighted-code"
import { Markdown } from "@/components/markdown"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { ChatEntry, FileContentInfo, SeenChange, Subagent, WorkFile } from "@/lib/agent"
import { changeOrigins, originOf, turnLabel, type ChangeOrigin, type Origins } from "@/lib/change-origin"
import { languageForPath } from "@/lib/highlight"
import { cn } from "@/lib/utils"

/** "12 KB" */
function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** The folder of a file as the user knows it: relative to the working directory, or with ~. */
function shownDir(dir: string, cwd: string | null) {
  if (cwd && dir === cwd) return ""
  if (cwd && dir.startsWith(`${cwd}/`)) return dir.slice(cwd.length + 1)
  const home = /^\/(Users|home)\/[^/]+/.exec(dir)?.[0]
  return home ? `~${dir.slice(home.length)}` : dir
}

/** The file as the prompt names it: relative to the working directory when inside it. */
function mentionOf(file: string, cwd: string | null) {
  const shown = cwd && file.startsWith(`${cwd}/`) ? file.slice(cwd.length + 1) : file
  return `@${/\s/.test(shown) ? `"${shown}"` : shown}`
}

interface FilesPanelProps {
  files: WorkFile[]
  cwd: string | null
  entries: ChatEntry[]
  subagents: Record<string, Subagent>
  running: boolean
  seen: Record<string, SeenChange>
  contents: Record<string, FileContentInfo>
  onRequestFile: (path: string) => void
  onPin: (path: string, pinned: boolean) => void
  pinResult: { status: "idle" | "working" | "done" | "error"; error?: string }
  /** Adds "@file" to the prompt. */
  onMention: (text: string) => void
  onClose: () => void
}

type Kind = "new" | "changed" | "deleted"

/**
 * The Files panel: the conversation's files outside git (the Git panel has those in a
 * repository). Pinned files, the files the agent wrote (new, changed or deleted, newest turn
 * first) and, folded, those it only read. A row opens the file's text (Markdown rendered); each
 * can be mentioned in the prompt, copied, pinned, and in the desktop app opened or shown in Finder.
 */
export function FilesPanel({
  files,
  cwd,
  entries,
  subagents,
  running,
  seen,
  contents,
  onRequestFile,
  onPin,
  pinResult,
  onMention,
  onClose,
}: FilesPanelProps) {
  const origins = useMemo(() => changeOrigins(entries, subagents, cwd), [entries, subagents, cwd])
  const turns = origins.prompts.length
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [readOpen, setReadOpen] = useState(false)
  const [pinning, setPinning] = useState(false)
  const [pinPath, setPinPath] = useState("")

  const originFor = (file: WorkFile) => originOf(origins, file.path, seen[file.path])
  const kindOf = (file: WorkFile): Kind => (!file.exists ? "deleted" : file.created ? "new" : "changed")

  // Newest turn first; then by name.
  const byTurn = (a: WorkFile, b: WorkFile) =>
    (originFor(b)?.turn ?? 0) - (originFor(a)?.turn ?? 0) || a.name.localeCompare(b.name)
  const pinned = files.filter((f) => f.pinned).sort((a, b) => a.name.localeCompare(b.name))
  const written = files.filter((f) => f.written).sort(byTurn)
  const read = files.filter((f) => f.read && !f.written).sort((a, b) => a.name.localeCompare(b.name))

  // The pin form closes once the server took the file.
  const [pinAsked, setPinAsked] = useState(false)
  if (pinAsked && pinResult.status === "done") {
    setPinAsked(false)
    setPinning(false)
    setPinPath("")
  }
  const submitPin = (event: FormEvent) => {
    event.preventDefault()
    if (!pinPath.trim()) return
    setPinAsked(true)
    onPin(pinPath.trim(), true)
  }

  const row = (file: WorkFile, section: "pinned" | "written" | "read") => {
    const key = `${section}:${file.path}`
    return (
      <FileRow
        key={key}
        file={file}
        dir={shownDir(file.dir, cwd)}
        kind={section === "written" ? kindOf(file) : null}
        origin={section === "written" ? originFor(file) : null}
        origins={origins}
        turns={turns}
        running={running}
        content={contents[file.path]}
        open={open[key] ?? false}
        onToggle={() => setOpen((prev) => ({ ...prev, [key]: !prev[key] }))}
        onRequest={onRequestFile}
        onPin={() => onPin(file.path, !file.pinned)}
        onMention={() => onMention(mentionOf(file.path, cwd))}
      />
    )
  }

  return (
    <section aria-label="Files" className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background">
      <header className="flex items-center gap-2 border-b py-1 pr-1 pl-3">
        <span className="font-medium">Files</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {written.length} written · {read.length} read
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={pinning}
            onClick={() => setPinning((v) => !v)}
            title="Keep a file in this list, by its path"
          >
            <PinIcon aria-hidden />
            Pin a file
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Close files" onClick={onClose}>
            <XIcon />
          </Button>
        </div>
      </header>
      {pinning && (
        <form onSubmit={submitPin} className="flex flex-col gap-1 border-b px-3 py-2">
          <div className="flex gap-1.5">
            <Input
              autoFocus
              aria-label="Path of the file to pin"
              placeholder="~/Documents/spec.md, or a path in the folder"
              value={pinPath}
              onChange={(event) => setPinPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setPinning(false)
              }}
              className="h-7 font-mono text-xs"
            />
            <Button type="submit" size="sm" disabled={!pinPath.trim() || pinResult.status === "working"}>
              Pin
            </Button>
          </div>
          {pinAsked && pinResult.status === "error" && (
            <p role="alert" className="text-xs text-destructive">
              {pinResult.error}
            </p>
          )}
        </form>
      )}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {files.length === 0 && (
          <p className="p-3 text-muted-foreground">
            The files the agent writes and reads outside git show up here, wherever they are. Files in a repository are in the Git panel.
          </p>
        )}
        {pinned.length > 0 && (
          <>
            <SectionHeader title="Pinned" count={pinned.length} />
            {pinned.map((f) => row(f, "pinned"))}
          </>
        )}
        {written.length > 0 && (
          <>
            <SectionHeader title="Written" count={written.length} />
            {written.map((f) => row(f, "written"))}
          </>
        )}
        {read.length > 0 && (
          <>
            <SectionHeader title="Read" count={read.length} open={readOpen} onToggle={() => setReadOpen((v) => !v)} />
            {readOpen && read.map((f) => row(f, "read"))}
          </>
        )}
      </div>
    </section>
  )
}

function SectionHeader({
  title,
  count,
  open,
  onToggle,
}: {
  title: string
  count: number
  /** Foldable sections only. */
  open?: boolean
  onToggle?: () => void
}) {
  const content = (
    <>
      {onToggle && (
        <ChevronRightIcon
          aria-hidden
          className={cn("size-3.5 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")}
        />
      )}
      <span className="font-medium">{title}</span>
      <span className="ml-auto font-mono text-xs text-muted-foreground">{count}</span>
    </>
  )
  const className = "sticky top-0 z-20 flex h-8 w-full items-center gap-1.5 border-b bg-muted/80 px-3 text-left backdrop-blur"
  return onToggle ? (
    <button type="button" aria-expanded={open} onClick={onToggle} className={cn(className, "outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50")}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  )
}

const KIND_STYLE: Record<Kind, string> = {
  new: "border-green-600/40 text-green-700 dark:text-green-400",
  changed: "border-amber-600/40 text-amber-700 dark:text-amber-400",
  deleted: "border-red-600/40 text-red-700 dark:text-red-400",
}

/** Who changed the file: the turn, with its prompt and tool calls in the tooltip. */
function TurnTag({ origin, origins, turns, running }: { origin: ChangeOrigin; origins: Origins; turns: number; running: boolean }) {
  const now = running && origin.turn === turns
  const prompt = origins.prompts[origin.turn - 1]?.replace(/\s+/g, " ").trim()
  const lines = [
    prompt ? `Prompt: ${prompt.length > 100 ? `${prompt.slice(0, 100)}…` : prompt}` : `Turn ${origin.turn}`,
    ...(origin.tools.length > 0 ? origin.tools.slice(0, 6) : ["Written by a shell command"]),
  ]
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-1.5 text-[11px]",
        now
          ? "animate-pulse bg-amber-100 text-amber-800 motion-reduce:animate-none dark:bg-amber-950 dark:text-amber-300"
          : "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
      )}
      title={lines.join("\n")}
    >
      {turnLabel(origin.turn, turns, running)}
    </span>
  )
}

function FileRow({
  file,
  dir,
  kind,
  origin,
  origins,
  turns,
  running,
  content,
  open,
  onToggle,
  onRequest,
  onPin,
  onMention,
}: {
  file: WorkFile
  dir: string
  /** Written files only. */
  kind: Kind | null
  origin: ChangeOrigin | null
  origins: Origins
  turns: number
  running: boolean
  content: FileContentInfo | undefined
  open: boolean
  onToggle: () => void
  onRequest: (path: string) => void
  onPin: () => void
  onMention: () => void
}) {
  // Asked for when opened, and again when the file changed (the old text is dropped then).
  useEffect(() => {
    if (open && file.exists && !content) onRequest(file.path)
  }, [open, file.exists, file.path, content, onRequest])
  const [copied, setCopied] = useState(false)
  const desktop = window.myCodeDesktop
  const markdown = /\.(md|markdown|mdx)$/i.test(file.name)
  const language = languageForPath(file.path)
  const icon = "size-6 shrink-0 text-muted-foreground"
  return (
    <div className="group/file border-b">
      <div className="sticky top-8 z-10 flex items-center gap-1.5 bg-background py-1 pr-2 pl-1">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? `Hide ${file.path}` : `Show ${file.path}`}
          onClick={onToggle}
          disabled={!file.exists}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-0.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:hover:bg-transparent"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
              open && "rotate-90",
              !file.exists && "invisible"
            )}
          />
          {kind && <span className={cn("shrink-0 rounded border px-1 text-[10px] leading-4", KIND_STYLE[kind])}>{kind}</span>}
          <span className={cn("min-w-0 truncate", !file.exists && "text-muted-foreground line-through")} title={file.path}>
            <span className="font-medium">{file.name}</span>
            {dir && <span className="ml-2 text-xs text-muted-foreground">{dir}</span>}
          </span>
        </button>
        {/* The actions show on hover (and when focused), the facts otherwise. */}
        <span className="flex shrink-0 items-center gap-1.5 group-focus-within/file:hidden group-hover/file:hidden">
          {origin && <TurnTag origin={origin} origins={origins} turns={turns} running={running} />}
          {file.pinned && <PinIcon aria-label="Pinned" className="size-3 text-muted-foreground" />}
          <span className="font-mono text-xs text-muted-foreground">
            {file.exists && file.size !== null ? formatSize(file.size) : file.exists ? "" : "gone"}
          </span>
        </span>
        <span className="hidden shrink-0 items-center group-focus-within/file:flex group-hover/file:flex">
          <Button variant="ghost" size="icon-xs" className={icon} aria-label={`Mention ${file.name} in the prompt`} title="Mention in the prompt" onClick={onMention}>
            <AtSignIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className={icon}
            aria-label={`Copy the path of ${file.name}`}
            title={copied ? "Copied" : "Copy the path"}
            onClick={() => {
              void navigator.clipboard.writeText(file.path).then(() => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1200)
              })
            }}
          >
            <CopyIcon />
          </Button>
          {desktop?.openPath && file.exists && (
            <Button variant="ghost" size="icon-xs" className={icon} aria-label={`Open ${file.name}`} title="Open with its default app" onClick={() => void desktop.openPath?.(file.path)}>
              <ExternalLinkIcon />
            </Button>
          )}
          {desktop?.showItemInFolder && file.exists && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={icon}
              aria-label={`Show ${file.name} in its folder`}
              title={/Mac/.test(navigator.platform) ? "Show in Finder" : "Show in its folder"}
              onClick={() => void desktop.showItemInFolder?.(file.path)}
            >
              <FolderOpenIcon />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className={icon}
            aria-label={file.pinned ? `Unpin ${file.name}` : `Pin ${file.name}`}
            title={file.pinned ? "Unpin" : "Pin: keep it at the top"}
            onClick={onPin}
          >
            {file.pinned ? <PinOffIcon /> : <PinIcon />}
          </Button>
        </span>
      </div>
      {open && file.exists && (
        <div className="px-3 pb-2">
          {!content ? (
            <p className="py-1 text-xs text-muted-foreground">Loading…</p>
          ) : content.error ? (
            <p role="alert" className="py-1 text-xs text-destructive">
              {content.error}
            </p>
          ) : content.binary ? (
            <p className="py-1 text-xs text-muted-foreground">Binary file.</p>
          ) : (
            <>
              {markdown ? (
                <div className="rounded-md border p-3 text-sm">
                  <Markdown text={content.text} />
                </div>
              ) : (
                <pre className="overflow-x-auto rounded-md border bg-muted/40 p-2 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {language ? <HighlightedCode code={content.text} language={language} /> : <code>{content.text}</code>}
                </pre>
              )}
              {content.truncated && <p className="pt-1 text-xs text-muted-foreground">Only the first 512 KB are shown.</p>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Above the prompt: a files icon and the number of files the agent wrote (outside git; the repo
 * chip next to it has those in git). A click opens or closes the Files panel.
 */
export function FilesChip({ files, open, onToggle }: { files: WorkFile[]; open: boolean; onToggle: () => void }) {
  const written = files.filter((f) => f.written).length
  const read = files.filter((f) => f.read && !f.written).length
  const label = `${written} file${written === 1 ? "" : "s"} written outside git${read > 0 ? `, ${read} read` : ""}`
  return (
    <Button
      variant="ghost"
      size="xs"
      aria-expanded={open}
      aria-label={`${label}. Show the Files panel`}
      title={label}
      onClick={onToggle}
      className="shrink-0 font-mono text-muted-foreground hover:text-foreground"
    >
      <FilesIcon aria-hidden />
      {written}
    </Button>
  )
}
