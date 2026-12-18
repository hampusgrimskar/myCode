import { useEffect, useMemo, useRef, useState } from "react"
import {
  AtSignIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  LinkIcon,
  RefreshCwIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import type { DirListing, RepoInfo, WorkFile } from "@/lib/agent"
import { cn } from "@/lib/utils"

/** A top folder of the tree: the project's own folder, or one linked to it. */
export interface TreeRoot {
  path: string
  label: string
  /**
   * The project's own folder, Tango's (sessions start in it): shown as "Project files", without
   * Tango's own files, and only when something else is in it (a file the agent wrote there).
   */
  own: boolean
}

/** Tango's files in a project's own folder (server/src/project-files.ts): not shown. */
const TANGO_FILES = new Set([".tango", "CLAUDE.md", ".claude"])

interface FilesPanelProps {
  roots: TreeRoot[]
  listings: Record<string, DirListing>
  /** Asks for a folder's entries; they arrive in `listings`. */
  onList: (path: string) => void
  /** The agent's files outside git (their marks); files in a repository get git's from `repos`. */
  files: WorkFile[]
  repos: RepoInfo[]
  /** Opens a file in a tab: the preview one, or one of its own (`keep`, a double click). */
  onOpen: (path: string, keep: boolean) => void
  /** The file shown in a tab now, if any. */
  shown: string | null
  /** Adds "@file" to the prompt. */
  onMention: (text: string) => void
  cwd: string | null
}

type Mark = "new" | "changed" | "read"

/** How a mark shows: a letter, as in VS Code, and what it means. */
const MARKS: Record<Mark, { letter: string; className: string; title: string }> = {
  new: { letter: "A", className: "text-green-700 dark:text-green-400", title: "New" },
  changed: { letter: "M", className: "text-amber-700 dark:text-amber-400", title: "Changed" },
  read: { letter: "R", className: "text-muted-foreground", title: "Read by the agent" },
}

/** "@path" for the prompt: relative to the working folder when in it; quoted with spaces. */
function mentionOf(file: string, cwd: string | null) {
  const relative = cwd && file.startsWith(cwd + "/") ? file.slice(cwd.length + 1) : file
  return /\s/.test(relative) ? `@"${relative}"` : `@${relative}`
}

const join = (dir: string, name: string) => (dir.endsWith("/") ? dir + name : `${dir}/${name}`)

/**
 * The Files panel: a tree of the project's folders, the project's own and the linked ones. A
 * folder's entries are asked for when it is opened, and again after each change the agent or git
 * reports. Everything shows (git-ignored files too) but .git and .DS_Store. Files get marks: git's
 * (new, changed) in a repository, the agent's (written, read) outside git; a folder with marked
 * files in it is marked too. A file opens in a tab: one click the preview tab, a double click its own.
 */
export function FilesPanel({ roots, listings, onList, files, repos, onOpen, shown, onMention, cwd }: FilesPanelProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(roots.map((r) => r.path)))
  // A root that is new (a folder linked meanwhile) starts open.
  const rootKey = roots.map((r) => r.path).join("\n")
  const [knownRoots, setKnownRoots] = useState(rootKey)
  if (knownRoots !== rootKey) {
    const before = new Set(knownRoots.split("\n"))
    setKnownRoots(rootKey)
    setExpanded((prev) => new Set([...prev, ...roots.map((r) => r.path).filter((p) => !before.has(p))]))
  }

  const marks = useMemo(() => {
    const byPath = new Map<string, Mark>()
    for (const repo of repos) {
      for (const change of repo.changes) {
        if (change.status === "D") continue
        byPath.set(join(repo.root, change.path), change.status === "A" || change.status === "?" ? "new" : "changed")
      }
    }
    for (const file of files) {
      if (!file.exists || byPath.has(file.path)) continue
      if (file.written) byPath.set(file.path, file.created ? "new" : "changed")
      else if (file.read) byPath.set(file.path, "read")
    }
    // The folders above a new or changed file (a read one does not mark them).
    const folders = new Set<string>()
    for (const [file, mark] of byPath) {
      if (mark === "read") continue
      for (let dir = file.slice(0, file.lastIndexOf("/")); dir.length > 1; dir = dir.slice(0, dir.lastIndexOf("/"))) {
        if (folders.has(dir)) break
        folders.add(dir)
      }
    }
    return { byPath, folders }
  }, [files, repos])

  // The open folders not listed yet are asked for.
  useEffect(() => {
    for (const dir of expanded) if (!listings[dir]) onList(dir)
  }, [expanded, listings, onList])
  // After a change the agent or git reports, the open folders are listed again.
  const changeKey = useMemo(
    () => JSON.stringify([files.map((f) => [f.path, f.mtime, f.exists]), repos.map((r) => [r.root, r.changes.map((c) => c.path)])]),
    [files, repos]
  )
  const expandedRef = useRef(expanded)
  useEffect(() => {
    expandedRef.current = expanded
  }, [expanded])
  const listedKey = useRef(changeKey)
  useEffect(() => {
    if (changeKey === listedKey.current) return
    listedKey.current = changeKey
    for (const dir of expandedRef.current) onList(dir)
  }, [changeKey, onList])

  const toggle = (dir: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(dir)) next.delete(dir)
      else next.add(dir)
      return next
    })
  const refresh = () => {
    for (const dir of expanded) onList(dir)
  }

  const ownKey = roots.filter((r) => r.own).map((r) => r.path).join("\n")
  const ownRoots = useMemo(() => new Set(ownKey ? ownKey.split("\n") : []), [ownKey])
  /** A folder's entries as the tree shows them: in a project's own folder, without Tango's files. */
  const entriesOf = (dir: string) => {
    const entries = listings[dir]?.entries ?? []
    return ownRoots.has(dir) ? entries.filter((e) => !TANGO_FILES.has(e.name)) : entries
  }
  // A project's own folder is asked for (whether something is in it) even while it is not shown.
  useEffect(() => {
    for (const dir of ownRoots) if (!listings[dir]) onList(dir)
  }, [ownRoots, listings, onList])

  const renderDir = (dir: string, depth: number): React.ReactNode => {
    const listing = listings[dir]
    if (!listing) return <Hint depth={depth}>Loading…</Hint>
    if (listing.error) return <Hint depth={depth} error>{listing.error}</Hint>
    if (entriesOf(dir).length === 0) return <Hint depth={depth}>Empty</Hint>
    return (
      <>
        {entriesOf(dir).map((entry) => {
          const full = join(dir, entry.name)
          if (entry.dir) {
            const open = expanded.has(full)
            return (
              <li key={full} role="none">
                <Row
                  depth={depth}
                  label={entry.name}
                  title={full}
                  folder={{ open, onToggle: () => toggle(full) }}
                  link={entry.link}
                  mark={marks.folders.has(full) ? "changed" : null}
                  dot
                />
                {open && <ul role="group">{renderDir(full, depth + 1)}</ul>}
              </li>
            )
          }
          return (
            <li key={full} role="none">
              <Row
                depth={depth}
                label={entry.name}
                title={full}
                link={entry.link}
                mark={marks.byPath.get(full) ?? null}
                selected={full === shown}
                onOpen={(keep) => onOpen(full, keep)}
                file={{ path: full, onMention: () => onMention(mentionOf(full, cwd)) }}
              />
            </li>
          )
        })}
        {listing.truncated && <Hint depth={depth}>More entries are not shown.</Hint>}
      </>
    )
  }

  return (
    <section aria-label="Files" className="flex h-full w-full min-w-0 flex-col overflow-hidden bg-background">
      <header className="flex items-center gap-2 border-b py-1 pr-1 pl-3">
        <span className="font-medium">Files</span>
        <Button variant="ghost" size="icon-xs" className="ml-auto" aria-label="Refresh" title="List the open folders again" onClick={refresh}>
          <RefreshCwIcon />
        </Button>
      </header>
      <ul role="tree" aria-label="Project files" className="min-h-0 flex-1 overflow-y-auto py-1 text-sm">
        {roots.map((root) => {
          // The project's own folder: only with something of its own in it.
          if (root.own && entriesOf(root.path).length === 0) return null
          const open = expanded.has(root.path)
          return (
            <li key={root.path} role="none">
              <Row
                depth={0}
                label={root.label}
                title={root.own ? `${root.path} (the project's own folder, Tango's: files written here)` : root.path}
                folder={{ open, onToggle: () => toggle(root.path) }}
                mark={marks.folders.has(root.path) ? "changed" : null}
                dot
                root
              />
              {open && <ul role="group">{renderDir(root.path, 1)}</ul>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Hint({ depth, error, children }: { depth: number; error?: boolean; children: React.ReactNode }) {
  return (
    <li role="none" className={cn("py-0.5 pr-2 text-xs", error ? "text-destructive" : "text-muted-foreground")} style={{ paddingLeft: 12 + depth * 14 + 18 }}>
      {children}
    </li>
  )
}

/** One line of the tree: a folder (opens and closes) or a file (opens in a tab). */
function Row({
  depth,
  label,
  title,
  folder,
  link,
  mark,
  dot,
  root,
  selected,
  onOpen,
  file,
}: {
  depth: number
  label: string
  title: string
  folder?: { open: boolean; onToggle: () => void }
  link?: boolean
  mark: Mark | null
  /** A folder's mark is a dot: something in it changed. */
  dot?: boolean
  root?: boolean
  selected?: boolean
  onOpen?: (keep: boolean) => void
  file?: { path: string; onMention: () => void }
}) {
  const [copied, setCopied] = useState(false)
  const desktop = window.tangoDesktop
  const style = mark ? MARKS[mark] : null
  const Icon = folder ? (folder.open ? FolderOpenIcon : FolderIcon) : FileIcon
  return (
    <div className="group/row relative flex items-center">
      <button
        type="button"
        role="treeitem"
        aria-expanded={folder ? folder.open : undefined}
        aria-selected={selected ? true : undefined}
        aria-label={label}
        title={title}
        onClick={() => (folder ? folder.onToggle() : onOpen?.(false))}
        onDoubleClick={() => (folder ? undefined : onOpen?.(true))}
        className={cn(
          "flex h-6 w-full min-w-0 items-center gap-1 pr-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50",
          selected && "bg-muted",
          root && "font-medium"
        )}
        style={{ paddingLeft: 8 + depth * 14 }}
      >
        {folder ? (
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", folder.open && "rotate-90")}
          />
        ) : (
          <span aria-hidden className="w-3.5 shrink-0" />
        )}
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className={cn("min-w-0 truncate", style && !dot && style.className)}>{label}</span>
        {link && <LinkIcon aria-label="Link" className="size-3 shrink-0 text-muted-foreground" />}
        {style && (
          <span className={cn("ml-auto shrink-0 pl-2 group-focus-within/row:invisible group-hover/row:invisible", style.className)} title={dot ? "Has changes" : style.title}>
            {dot ? <span aria-label="Has changes" className="inline-block size-1.5 rounded-full bg-current align-middle" /> : <span aria-label={style.title} className="font-mono text-xs">{style.letter}</span>}
          </span>
        )}
      </button>
      {/* A file's actions show on hover (and when focused). */}
      {file && (
        <span className="absolute inset-y-0 right-1 hidden items-center bg-muted group-focus-within/row:flex group-hover/row:flex">
          <Button variant="ghost" size="icon-xs" aria-label={`Mention ${label} in the prompt`} title="Mention in the prompt" onClick={file.onMention}>
            <AtSignIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Copy the path of ${label}`}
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
          {desktop?.openPath && (
            <Button variant="ghost" size="icon-xs" aria-label={`Open ${label}`} title="Open with its default app" onClick={() => void desktop.openPath?.(file.path)}>
              <ExternalLinkIcon />
            </Button>
          )}
        </span>
      )}
    </div>
  )
}
