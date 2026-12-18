import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react"
import { ChevronDownIcon, FolderIcon, FolderOpenIcon, FoldersIcon, MoreHorizontalIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"

import { useFolderPicker } from "@/components/folder-picker"
import { ProjectFoldersDialog } from "@/components/project-folders-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import type { Project, SavedSession } from "@/lib/agent"
import { apiFetch } from "@/lib/api"
import { DEFAULT_PROJECTS_FOLDER, useSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"

/** The last part of a path ("/a/b/" → "b"). */
function folderName(path: string) {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path
}

/** A path with the home folder as "~". */
function shortPath(path: string) {
  const home = /^\/(Users|home)\/[^/]+/.exec(path)?.[0]
  return home ? `~${path.slice(home.length)}` : path
}

/** Where the last blank project's work folder was made: the next one starts there (else in the projects folder). */
const LOCATION_KEY = "tango.blank-project-location"

/** How long ago `iso` was, short: "now", "5 min ago", "2 h ago", "3 d ago", then the date. */
function timeAgo(iso: string, now: number) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (!(minutes >= 1)) return "now"
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))} d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

interface ProjectPickerProps {
  /** The agent's working folder: the root of the project shown. */
  cwd: string | null
  projects: Project[]
  /** For each project's number of sessions and when it was used last. */
  sessions: SavedSession[]
  disabled: boolean
  /** Work in this project: its root becomes the working folder. */
  onOpen: (root: string) => void
  /**
   * A new project with a folder of its own, worked in once made: from an existing folder (linked),
   * or blank (a work folder made in `location` and linked).
   */
  onCreate: (name: string, link: { folder: string } | { location: string }) => void
  /** A folder the user trusts joins a project, or leaves it. */
  onAddFolder: (id: string, path: string) => void
  onRemoveFolder: (id: string, path: string) => void
  onRename: (id: string, name: string) => void
  /** `workFolder`: a blank project's work folder is deleted too. */
  onDelete: (id: string, workFolder: boolean) => void
  /** "outline" on the new-session screen; "status": a small text button for the status bar. */
  variant: "outline" | "status"
  className?: string
}

/**
 * Shows the project the agent works in. A click opens a dialog with the projects, used last
 * first, searchable, each with its folders, rename and delete; and "New project…": a name and,
 * optionally, a folder to link (without one the project is empty).
 */
export function ProjectPicker({
  cwd,
  projects,
  sessions,
  disabled,
  onOpen,
  onCreate,
  onAddFolder,
  onRemoveFolder,
  onRename,
  onDelete,
  variant,
  className,
}: ProjectPickerProps) {
  const current = cwd ? projects.find((p) => p.root === cwd) : undefined
  const label = current?.name ?? (cwd ? folderName(cwd) : "…")
  const [choosing, setChoosing] = useState(false)
  const [query, setQuery] = useState("")
  const [highlight, setHighlight] = useState(0)
  /**
   * The new-project form: blank (a work folder made in `location`) or from an existing folder,
   * with its name.
   */
  const [creating, setCreating] = useState<
    { kind: "blank"; name: string; location: string } | { kind: "existing"; name: string; folder: string | null } | null
  >(null)
  /** The project being renamed (with its new name), or asked to be deleted. */
  const [renaming, setRenaming] = useState<{ project: Project; name: string } | null>(null)
  const [deleting, setDeleting] = useState<Project | null>(null)
  /** In the delete dialog: also the work folder Tango made (off unless ticked). */
  const [deleteWork, setDeleteWork] = useState(false)
  /** The id of the project whose folders are shown (its latest data comes from `projects`). */
  const [foldersOf, setFoldersOf] = useState<string | null>(null)
  const projectsFolder = useSetting("projectsFolder") ?? DEFAULT_PROJECTS_FOLDER
  const existingPicker = useFolderPicker({
    title: "Folder to link",
    description: "The project's agents may work in this folder. Tango adds nothing to it.",
    action: "Use this folder",
  })
  const locationPicker = useFolderPicker({
    title: "Location",
    description: "The project's work folder is made in this folder, named as the project.",
    action: "Use this folder",
  })
  const [now] = useState(() => Date.now())

  /** Each project's sessions: how many, and the newest one's time. */
  const usage = useMemo(() => {
    const byRoot = new Map<string, { count: number; last: string | null }>()
    for (const s of sessions) {
      const u = byRoot.get(s.cwd) ?? { count: 0, last: null }
      u.count++
      if (!u.last || s.updatedAt > u.last) u.last = s.updatedAt
      byRoot.set(s.cwd, u)
    }
    return byRoot
  }, [sessions])
  const usageOf = (p: Project) => usage.get(p.root) ?? { count: 0, last: null }

  // Used last first; never-used ones by name, after them.
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const at = (p: Project) => usage.get(p.root)?.last ?? ""
    return projects
      .filter((p) => words.every((w) => `${p.name} ${p.root} ${p.folders.join(" ")}`.toLowerCase().includes(w)))
      .sort((a, b) => at(b).localeCompare(at(a)) || a.name.localeCompare(b.name))
  }, [projects, query, usage])
  const active = Math.min(highlight, Math.max(shown.length - 1, 0))

  const openChooser = () => {
    setQuery("")
    setHighlight(0)
    setChoosing(true)
  }
  const choose = (project: Project) => {
    setChoosing(false)
    if (project.root !== cwd) onOpen(project.root)
  }
  const onListKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const step = event.key === "ArrowDown" ? 1 : -1
      setHighlight((h) => Math.max(0, Math.min(shown.length - 1, Math.min(h, shown.length - 1) + step)))
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault()
      choose(shown[active])
    }
  }

  /** The name it gets: the one typed, or (from an existing folder) the folder's. */
  const nameOf = (form: NonNullable<typeof creating>) =>
    form.name.trim() || (form.kind === "existing" && form.folder ? folderName(form.folder) : "")
  /** The work folder a blank project would make, as the server names it (project-store.ts folderNameOf). */
  const target =
    creating?.kind === "blank" && creating.name.trim()
      ? `${creating.location.replace(/\/$/, "")}/${creating.name.trim().replace(/[/\\:]+/g, "-").replace(/^\.+/, "-")}`
      : null
  /** That folder is there already (a kept work folder, say): it can be linked instead. */
  const [taken, setTaken] = useState<string | null>(null)
  useEffect(() => {
    if (!target) return
    let current = true
    const timer = setTimeout(() => {
      // The Location's subfolders (a folder that is not there would be an error response).
      const location = target.slice(0, target.lastIndexOf("/")) || "/"
      const name = target.slice(target.lastIndexOf("/") + 1)
      void apiFetch(`/api/dirs?path=${encodeURIComponent(location)}`)
        .then((res) => (res.ok ? (res.json() as Promise<{ dirs?: string[] }>) : { dirs: [] }))
        .then(
          (body) => current && setTaken(body.dirs?.includes(name) ? target : null),
          () => {}
        )
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [target])
  const targetTaken = target !== null && taken === target
  const canCreate =
    creating !== null && nameOf(creating) !== "" && (creating.kind === "blank" ? !targetTaken : creating.folder !== null)
  const create = (event?: FormEvent) => {
    event?.preventDefault()
    if (!creating || !canCreate) return
    const name = nameOf(creating)
    if (creating.kind === "blank") {
      localStorage.setItem(LOCATION_KEY, creating.location)
      onCreate(name, { location: creating.location })
    } else onCreate(name, { folder: creating.folder! })
    setCreating(null)
    setChoosing(false)
  }

  const triggerLabel = `Project: ${label}. Change`
  return (
    <>
      {variant === "status" ? (
        <button
          type="button"
          className={cn(
            "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md px-1 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
            className
          )}
          disabled={disabled || !cwd}
          title={cwd ?? undefined}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          onClick={openChooser}
        >
          <FolderIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
        </button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          className={cn("max-w-full min-w-0 justify-start font-normal", className)}
          disabled={disabled || !cwd}
          title={cwd ?? undefined}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          onClick={openChooser}
        >
          <FolderIcon />
          <span className="shrink-0">{label}</span>
          {cwd && <span className="min-w-0 flex-1 truncate text-left font-mono text-xs text-muted-foreground">{shortPath(cwd)}</span>}
          <ChevronDownIcon className="ml-auto text-muted-foreground" />
        </Button>
      )}

      {/* The chooser; the dialogs it opens hide it while they are open. */}
      <Dialog
        open={choosing && !creating && !renaming && !deleting && !foldersOf}
        onOpenChange={(open) => !open && setChoosing(false)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Choose a project</DialogTitle>
            <DialogDescription>A session stays in its project: opening another one starts a new session there.</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Search projects"
            placeholder="Search projects"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setHighlight(0)
            }}
            onKeyDown={onListKey}
            autoFocus
          />
          <ul role="listbox" aria-label="Projects" className="max-h-80 overflow-y-auto rounded-lg border">
            {shown.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">{projects.length === 0 ? "No projects yet." : "No project matches."}</li>
            )}
            {shown.map((p, i) => {
              const u = usageOf(p)
              const facts = [
                u.count > 0 ? `${u.count} session${u.count === 1 ? "" : "s"}` : "No sessions",
                ...(u.last ? [timeAgo(u.last, now)] : []),
              ].join(" · ")
              return (
                <li
                  key={p.id}
                  role="option"
                  aria-selected={i === active}
                  aria-current={p.root === cwd ? "true" : undefined}
                  className={cn("group/project flex items-center gap-2 border-b pr-1 last:border-b-0", i === active && "bg-muted")}
                  onMouseEnter={() => setHighlight(i)}
                >
                  <button type="button" className="flex min-w-0 flex-1 flex-col px-3 py-2 text-left outline-none" onClick={() => choose(p)}>
                    <span className="flex items-center gap-2">
                      <span className="truncate font-medium">{p.name}</span>
                      {p.root === cwd && <span className="shrink-0 text-xs text-muted-foreground">current</span>}
                    </span>
                    <span className="truncate font-mono text-xs text-muted-foreground" title={p.root}>
                      {shortPath(p.root)}
                      {p.folders.length > 0 && ` · ${p.folders.length} linked folder${p.folders.length === 1 ? "" : "s"}`}
                    </span>
                  </button>
                  <span className="shrink-0 text-xs text-muted-foreground">{facts}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${p.name}`} title="Folders, rename, delete" />}
                    >
                      <MoreHorizontalIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setFoldersOf(p.id)}>
                        <FoldersIcon />
                        Folders…
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setRenaming({ project: p, name: p.name })}>
                        <PencilIcon />
                        Rename…
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        // Its sessions start in its folder: they would lose their project.
                        disabled={u.count > 0}
                        title={u.count > 0 ? `Delete its ${u.count} session${u.count === 1 ? "" : "s"} first` : undefined}
                        onClick={() => {
                          setDeleteWork(false)
                          setDeleting(p)
                        }}
                      >
                        <Trash2Icon />
                        Delete…
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              )
            })}
          </ul>
          <DialogFooter className="sm:justify-between">
            <span className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setCreating({ kind: "blank", name: "", location: localStorage.getItem(LOCATION_KEY) ?? projectsFolder })}
              >
                <PlusIcon />
                New blank project…
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  // The folder first, then the form with it.
                  existingPicker.pick(cwd ?? "~", (folder) => setCreating({ kind: "existing", name: "", folder }))
                }
              >
                <FolderOpenIcon />
                New project from existing…
              </Button>
            </span>
            <Button disabled={!shown[active]} onClick={() => shown[active] && choose(shown[active])}>
              Open
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={creating !== null} onOpenChange={(open) => !open && setCreating(null)}>
        {creating && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{creating.kind === "blank" ? "New blank project" : "New project from existing"}</DialogTitle>
              <DialogDescription>
                {creating.kind === "blank"
                  ? "Tango makes a work folder for it, named as the project, and links it."
                  : "The folder or repo is linked to the project. Tango adds nothing to it."}{" "}
                More folders can be linked later.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={create} className="flex flex-col gap-3">
              {creating.kind === "existing" && (
                <PathField
                  label="Folder"
                  value={creating.folder}
                  empty="Choose a folder or repo"
                  onChoose={() =>
                    existingPicker.pick(creating.folder ?? cwd ?? "~", (folder) => setCreating((c) => (c?.kind === "existing" ? { ...c, folder } : c)))
                  }
                />
              )}
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Name</span>
                <Input
                  aria-label="Project name"
                  placeholder={creating.kind === "existing" && creating.folder ? folderName(creating.folder) : "Name"}
                  value={creating.name}
                  onChange={(event) => setCreating({ ...creating, name: event.target.value })}
                  autoFocus
                />
              </label>
              {creating.kind === "blank" && (
                <>
                  <PathField
                    label="Location"
                    value={creating.location}
                    onChoose={() =>
                      locationPicker.pick(creating.location, (location) => setCreating((c) => (c?.kind === "blank" ? { ...c, location } : c)))
                    }
                  />
                  {target && !targetTaken && (
                    <p className="truncate font-mono text-xs text-muted-foreground">Makes {shortPath(target)}</p>
                  )}
                  {target && targetTaken && (
                    <div role="note" className="flex items-center gap-2 rounded-md border p-2 text-xs">
                      <span className="min-w-0 flex-1">
                        <span className="font-mono">{shortPath(target)}</span> exists already.
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setCreating({ kind: "existing", name: creating.name, folder: target })}
                      >
                        Link it instead
                      </Button>
                    </div>
                  )}
                </>
              )}
              {/* Enter in the name field creates it. */}
              <button type="submit" hidden />
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreating(null)}>
                Cancel
              </Button>
              <Button onClick={() => create()} disabled={!canCreate}>
                Create
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        {renaming && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Rename {renaming.project.name}</DialogTitle>
              <DialogDescription>Only the name in Tango changes; its folder keeps its name.</DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                const name = renaming.name.trim()
                if (!name) return
                if (name !== renaming.project.name) onRename(renaming.project.id, name)
                setRenaming(null)
              }}
            >
              <Input aria-label="Project name" value={renaming.name} onChange={(event) => setRenaming({ ...renaming, name: event.target.value })} autoFocus />
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button
                disabled={!renaming.name.trim()}
                onClick={() => {
                  if (renaming.name.trim() !== renaming.project.name) onRename(renaming.project.id, renaming.name.trim())
                  setRenaming(null)
                }}
              >
                Rename
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        {deleting && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete {deleting.name}?</DialogTitle>
              <DialogDescription>
                Tango forgets the project and removes its own files for it. The folders linked to it stay as they are.
              </DialogDescription>
            </DialogHeader>
            {deleting.workFolder && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={deleteWork}
                  onChange={(event) => setDeleteWork(event.target.checked)}
                />
                <span className="min-w-0">
                  Also delete the work folder <span className="font-mono text-xs break-all">{shortPath(deleting.workFolder)}</span>{" "}
                  and everything in it
                </span>
              </label>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleting(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  onDelete(deleting.id, deleteWork && Boolean(deleting.workFolder))
                  setDeleting(null)
                }}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {existingPicker.dialog}
      {locationPicker.dialog}
      <ProjectFoldersDialog
        project={projects.find((p) => p.id === foldersOf) ?? null}
        onClose={() => setFoldersOf(null)}
        onAdd={onAddFolder}
        onRemove={onRemoveFolder}
      />
    </>
  )
}

/** A folder of the new-project form: its path and a Choose… button. */
function PathField({ label, value, empty, onChoose }: { label: string; value: string | null; empty?: string; onChoose: () => void }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <span className={cn("min-w-0 flex-1 truncate font-mono text-xs", !value && "text-muted-foreground")} title={value ?? undefined}>
          {value ? shortPath(value) : empty}
        </span>
        <Button variant="outline" size="sm" onClick={onChoose}>
          Choose…
        </Button>
      </div>
    </div>
  )
}
