import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  ChevronRightIcon,
  ClockIcon,
  EllipsisIcon,
  FolderIcon,
  GitBranchIcon,
  PencilIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react"

import { AgentIcon } from "@/components/agent-icon"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { ScrollThumb } from "@/components/scroll-thumb"
import { TangoSpinner } from "@/components/tango-spinner"
import type { ConnectorInfo, Project, SavedSession } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface SessionSidebarProps {
  sessions: SavedSession[]
  /** For the names of the groups: a session belongs to the project whose root is its folder. */
  projects: Project[]
  /** For the agent's name next to each session. */
  connectors: ConnectorInfo[]
  /** The open session, highlighted. */
  current: { connectorId: string; sessionId: string } | null
  /** The current folder (a project's root); its sessions come first. */
  cwd: string | null
  /** True without a connection to the server. */
  disabled: boolean
  onNew: () => void
  onOpen: (connectorId: string, sessionId: string) => void
  /** At the bottom left, e.g. the app settings button. */
  footer: ReactNode
  onRename: (connectorId: string, sessionId: string, title: string) => void
  onDelete: (connectorId: string, sessionId: string) => void
}

/** The last part of a path ("/a/b/" → "b"). */
function folderName(path: string) {
  return path.replace(/\/+$/, "").split("/").pop() || path
}

/** How long ago `iso` was, short: "now", "5 min ago", "2 h ago", "3 d ago", then the date ("12 Nov"). */
function timeAgo(iso: string, now: number) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (!(minutes >= 1)) return "now"
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))} d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

/** The current time, again every minute (for "5 min ago"). */
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** Where the folders folded in the list are remembered (their paths, or RECENT_ID). */
const FOLDED_KEY = "tango.folded-folders"

/** The Recents group, in the folded list (no folder path starts with a NUL). */
const RECENT_ID = "\u0000recent"
/** How many sessions Recents shows. */
const RECENT_COUNT = 5

function loadFolded(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]")
    return Array.isArray(stored) ? stored.filter((f): f is string => typeof f === "string") : []
  } catch {
    return []
  }
}

/** A default branch says little in the list: most sessions of a folder are on it. */
const DEFAULT_BRANCHES = new Set(["main", "master"])

/** The context % shows from this much on: a hint that the session will soon need compacting. */
const CONTEXT_SHOWN_FROM = 70

/**
 * The sessions started in Tango, of all agents and projects: Recents (the newest of all projects)
 * first, then grouped by project: the current one first, then the one with the newest session;
 * newest first within each.
 */
export function SessionSidebar({
  sessions,
  projects,
  connectors,
  current,
  cwd,
  disabled,
  onNew,
  onOpen,
  footer,
  onRename,
  onDelete,
}: SessionSidebarProps) {
  const [search, setSearch] = useState("")
  const listRef = useRef<HTMLDivElement>(null)
  const now = useNow()
  /** Folders whose sessions are hidden; a search shows them all. */
  const [folded, setFolded] = useState<string[]>(loadFolded)
  const toggleFolder = (folder: string) => {
    const next = folded.includes(folder) ? folded.filter((f) => f !== folder) : [...folded, folder]
    setFolded(next)
    localStorage.setItem(FOLDED_KEY, JSON.stringify(next))
  }
  /** The session asked to be deleted. */
  const [deleting, setDeleting] = useState<SavedSession | null>(null)
  /** The session being renamed, and the name typed for it. */
  const [renaming, setRenaming] = useState<SavedSession | null>(null)
  const [newName, setNewName] = useState("")
  /** The row (its `key` below) whose ⋯ menu is open: its button stays shown. */
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const saveName = () => {
    const name = newName.trim()
    if (renaming && name && name !== (renaming.title || "New session")) {
      onRename(renaming.connectorId, renaming.id, name)
    }
    setRenaming(null)
  }
  /** The name of the project that starts in `folder`; the folder's name without one. */
  const placeName = (folder: string) => projects.find((p) => p.root === folder)?.name ?? folderName(folder)
  const query = search.trim().toLowerCase()
  const matching = sessions.filter((s) =>
    [s.title ?? "", placeName(s.cwd), connectors.find((c) => c.id === s.connectorId)?.name ?? ""]
      .join(" ")
      .toLowerCase()
      .includes(query)
  )
  const groups = new Map<string, SavedSession[]>()
  if (cwd && matching.some((s) => s.cwd === cwd)) groups.set(cwd, [])
  // Sessions whose turn ended out of sight come first (newest first), then the rest by their last turn.
  const sorted = [...matching].sort(
    (a, b) => Number(b.unread === true) - Number(a.unread === true) || b.updatedAt.localeCompare(a.updatedAt)
  )
  for (const session of sorted) {
    groups.set(session.cwd, [...(groups.get(session.cwd) ?? []), session])
  }
  /** Recents (the newest of all projects, also listed in their own) when there is more than
      one project and no search, then the projects. */
  const sections = [
    ...(!query && groups.size > 1
      ? [
          {
            id: RECENT_ID,
            label: "Recent",
            hint: "The latest sessions of all projects",
            recent: true,
            items: sorted.slice(0, RECENT_COUNT),
          },
        ]
      : []),
    ...[...groups].map(([folder, items]) => ({
      id: folder,
      label: placeName(folder),
      hint: folder,
      recent: false,
      items,
    })),
  ]

  return (
    <nav
      aria-label="Sessions"
      className="flex h-full w-full shrink-0 flex-col gap-3 islands:pr-2"
    >
      {/* Search on the left, New session as a square-pen icon on the right; without saved
          sessions only the icon shows. It stays put: only the list below scrolls. As far from
          the right edge as the logo is from the left one. */}
      <div className="flex shrink-0 items-center gap-1 pb-1 pr-4 islands:pr-0">
        {sessions.length > 0 && (
          <Input
            type="search"
            aria-label="Search sessions"
            placeholder="Search sessions"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-7 min-w-0 flex-1 text-xs focus-visible:ring-0 md:text-xs"
          />
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto shrink-0 hover:bg-sidebar-accent"
          aria-label="New session"
          title="New session"
          disabled={disabled}
          onClick={onNew}
        >
          <SquarePenIcon />
        </Button>
      </div>
      {/* The list scrolls; the settings below it stay at the bottom. The flat themes: rows across
          the whole panel, square, the text in line with the logo. The Rounded themes: rounded
          rows with the same gap on both sides, the scrollbar in the right one. */}
      <div className="group/scroll relative -ml-4 flex min-h-0 flex-1 flex-col islands:-mr-2 islands:ml-0">
      <div
        ref={listRef}
        // The flat themes draw their own scrollbar over the rows (ScrollThumb): a native one
        // takes a strip of its own, and the rows' backgrounds would stop short of the edge.
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto [scrollbar-width:none] islands:pr-2 islands:[scrollbar-width:thin]"
      >
        {matching.length === 0 && (
          <p className="px-4 text-xs text-muted-foreground islands:px-2">
            {sessions.length === 0 ? "No saved sessions." : "No session matches."}
          </p>
        )}
        {sections.map(({ id, label, hint, recent, items }) => {
          const isFolded = !query && folded.includes(id)
          return (
            <section key={id} className="flex flex-col gap-0.5">
              <h2 className="pb-1 text-xs text-muted-foreground">
                <button
                  type="button"
                  title={hint}
                  aria-expanded={!isFolded}
                  onClick={() => toggleFolder(id)}
                  className="flex w-full min-w-0 items-center gap-1.5 px-4 py-0.5 text-left outline-none islands:rounded-md islands:px-2 hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <ChevronRightIcon
                    className={cn(
                      "size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                      !isFolded && "rotate-90"
                    )}
                    aria-hidden
                  />
                  {recent ? (
                    <ClockIcon className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <FolderIcon className="size-3.5 shrink-0" aria-hidden />
                  )}
                  <span className="truncate">{label}</span>
                  {isFolded && <span className="ml-auto shrink-0 tabular-nums">{items.length}</span>}
                </button>
              </h2>
              {!isFolded && (
                <ul className="flex flex-col gap-0.5">
                  {items.map((session) => {
                    const title = session.title || "New session"
                    const agentName =
                      connectors.find((c) => c.id === session.connectorId)?.name ??
                      session.connectorId
                    const isCurrent =
                      session.id === current?.sessionId &&
                      session.connectorId === current.connectorId
                    // A session in Recents is also in its folder: each row has its own menu.
                    const key = `${id}\u0000${session.connectorId}/${session.id}`
                    return (
                      <li key={key} className="group relative">
                        <button
                          type="button"
                          title={`${title} (${agentName})`}
                          aria-current={isCurrent ? "true" : undefined}
                          disabled={disabled}
                          onClick={() => onOpen(session.connectorId, session.id)}
                          className={cn(
                            "flex w-full min-w-0 items-start gap-2 px-4 py-2 text-left outline-none islands:rounded-md islands:px-2 group-hover:bg-sidebar-accent group-focus-within:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
                            (isCurrent || menuFor === key) && "bg-sidebar-accent"
                          )}
                        >
                          <AgentIcon
                            connectorId={session.connectorId}
                            className="mt-0.5 size-4 shrink-0"
                          />
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span
                              className={cn(
                                "truncate",
                                (isCurrent || session.unread) && "font-medium",
                                !disabled && "group-focus-within:pr-6 group-hover:pr-6",
                                menuFor === key && "pr-6"
                              )}
                            >
                              {title}
                            </span>
                            {/* What it is doing now, else its last activity; then where. The agent is
                                its icon (and the tooltip). */}
                            <span className="flex h-4 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="sr-only">{agentName},</span>
                              {session.state === "running" ? (
                                <span className="flex shrink-0 items-center gap-1">
                                  <TangoSpinner aria-hidden />
                                  Working…
                                </span>
                              ) : session.state === "waiting" ? (
                                <span className="flex shrink-0 items-center gap-1 text-amber-600 dark:text-amber-400">
                                  <span className="size-2 rounded-full bg-amber-500" aria-hidden />
                                  Waiting for your answer
                                </span>
                              ) : session.unread ? (
                                <span
                                  title="Its turn ended while you were in another session"
                                  className="flex shrink-0 items-center gap-1 text-blue-600 dark:text-blue-400"
                                >
                                  <span className="size-2 rounded-full bg-blue-500" aria-hidden />
                                  Done · {timeAgo(session.updatedAt, now)}
                                  <span className="sr-only">, not opened yet</span>
                                </span>
                              ) : (
                                <span className="shrink-0">{timeAgo(session.updatedAt, now)}</span>
                              )}
                              {/* Recents mixes projects: say which one. */}
                              {recent && (
                                <span
                                  title={session.cwd}
                                  className="flex max-w-24 shrink-0 items-center gap-0.5"
                                >
                                  <span aria-hidden>·</span>
                                  <FolderIcon className="ml-1 size-3 shrink-0" aria-hidden />
                                  <span className="sr-only">project</span>
                                  <span className="truncate">{placeName(session.cwd)}</span>
                                </span>
                              )}
                              {session.branch && !DEFAULT_BRANCHES.has(session.branch) && (
                                <span
                                  title={`Branch ${session.branch} at the end of the last turn`}
                                  className="flex min-w-0 items-center gap-0.5"
                                >
                                  <span aria-hidden>·</span>
                                  <GitBranchIcon className="ml-1 size-3 shrink-0" aria-hidden />
                                  <span className="sr-only">branch</span>
                                  <span className="truncate font-mono">{session.branch}</span>
                                </span>
                              )}
                              {session.contextPercent != null &&
                                session.contextPercent >= CONTEXT_SHOWN_FROM && (
                                <span
                                  title={`Context window ${Math.round(session.contextPercent)}% full`}
                                  className="ml-auto shrink-0 tabular-nums text-amber-600 dark:text-amber-400"
                                >
                                  {Math.round(session.contextPercent)}%
                                  <span className="sr-only"> of the context window used</span>
                                </span>
                              )}
                            </span>
                            {session.preview && (
                              <span className="line-clamp-2 text-xs text-muted-foreground/80">
                                {session.preview}
                              </span>
                            )}
                          </span>
                        </button>
                        {/* At the end of the title line, on hover, when reached with the keyboard
                            or while its menu is open; the title makes room for it then. */}
                        {!disabled && (
                          <span
                            className={cn(
                              "absolute top-1.5 right-3 hidden group-focus-within:flex group-hover:flex islands:right-1",
                              menuFor === key && "flex"
                            )}
                          >
                            <DropdownMenu
                              open={menuFor === key}
                              onOpenChange={(open) => setMenuFor(open ? key : null)}
                            >
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`Options for ${title}`}
                                    title="Options"
                                    className="text-muted-foreground hover:bg-sidebar-border/60 hover:text-foreground data-popup-open:bg-sidebar-border/60 data-popup-open:text-foreground"
                                  />
                                }
                              >
                                <EllipsisIcon />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-36">
                                <DropdownMenuItem
                                  className="cursor-pointer"
                                  onClick={() => {
                                    setRenaming(session)
                                    setNewName(title)
                                  }}
                                >
                                  <PencilIcon />
                                  Rename
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  variant="destructive"
                                  className="cursor-pointer"
                                  onClick={() => setDeleting(session)}
                                >
                                  <Trash2Icon />
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )
        })}
      </div>
      <ScrollThumb target={listRef} className="islands:hidden" />
      </div>
      <div className="flex items-center gap-1">{footer}</div>
      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this session?</DialogTitle>
            <DialogDescription>
              “{deleting?.title || "New session"}” is removed from the list and, where the agent
              supports it, from the agent's own history. A reply it is working on is stopped. This
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) onDelete(deleting.connectorId, deleting.id)
                setDeleting(null)
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent>
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault()
              saveName()
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename session</DialogTitle>
              <DialogDescription>
                Your name stays: the agent's own titles no longer replace it.
              </DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              aria-label="Session name"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newName.trim()}>
                Rename
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </nav>
  )
}
