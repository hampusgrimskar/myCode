import { useState, type FormEvent } from "react"
import { ChevronDownIcon, FolderIcon, FolderOpenIcon, FoldersIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react"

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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import type { Project } from "@/lib/agent"
import { DEFAULT_PROJECTS_FOLDER, useSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"

/** The last part of a path ("/a/b/" → "b"). */
function folderName(path: string) {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path
}

interface ProjectPickerProps {
  /** The agent's working folder: the root of the project shown. */
  cwd: string | null
  projects: Project[]
  disabled: boolean
  /** Work in this project: its root becomes the working folder. */
  onOpen: (root: string) => void
  /** A new project with a folder of its own, `folder` linked to it if given; worked in once made. */
  onCreate: (name: string, folder?: string) => void
  /** A folder the user trusts joins a project, or leaves it. */
  onAddFolder: (id: string, path: string) => void
  onRemoveFolder: (id: string, path: string) => void
  onRename: (id: string, name: string) => void
  onDelete: (id: string) => void
  /** The saved sessions that start in the current project: it cannot be deleted while it has some. */
  sessionCount: number
  /** "outline" on the new-session screen; "status": a small text button for the status bar. */
  variant: "outline" | "status"
  className?: string
}

/**
 * Shows the project the agent works in; its menu lists the projects to switch to, and makes new
 * ones, each with a folder of its own in the projects folder: empty, or with a folder linked.
 */
export function ProjectPicker({
  cwd,
  projects,
  disabled,
  onOpen,
  onCreate,
  onAddFolder,
  onRemoveFolder,
  onRename,
  onDelete,
  sessionCount,
  variant,
  className,
}: ProjectPickerProps) {
  const current = cwd ? projects.find((p) => p.root === cwd) : undefined
  const label = current?.name ?? (cwd ? folderName(cwd) : "…")
  const sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name))
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState("")
  /** The current project being renamed (its new name), or asked to be deleted. */
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  /** The id of the project whose folders are shown (its latest data comes from `projects`). */
  const [foldersOf, setFoldersOf] = useState<string | null>(null)
  const projectsFolder = useSetting("projectsFolder") ?? DEFAULT_PROJECTS_FOLDER
  const folders = useFolderPicker({
    title: "New project with a folder",
    description: `A new project in ${projectsFolder}, with this folder linked to it. Tango adds nothing to the folder.`,
    action: "Use this folder",
  })

  const fromFolder = () => {
    folders.pick(cwd ?? "~", (folder) => {
      // A project of older sessions starts in that folder itself: it is opened instead.
      const older = projects.find((p) => p.root === folder && !p.own)
      if (older) onOpen(older.root)
      else onCreate(folderName(folder), folder)
    })
  }

  const createEmpty = (event?: FormEvent) => {
    event?.preventDefault()
    if (!name.trim()) return
    onCreate(name.trim())
    setNaming(false)
  }

  const triggerLabel = `Project: ${label}. Change`
  return (
    <>
      <DropdownMenu>
        {variant === "status" ? (
          <DropdownMenuTrigger
            className={cn(
              "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md px-1 text-xs text-muted-foreground outline-none hover:text-foreground aria-expanded:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
              className
            )}
            disabled={disabled || !cwd}
            title={cwd ?? undefined}
            aria-label={triggerLabel}
          >
            <FolderIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{label}</span>
          </DropdownMenuTrigger>
        ) : (
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className={cn("max-w-full min-w-0 justify-start font-normal", className)}
              />
            }
            disabled={disabled || !cwd}
            title={cwd ?? undefined}
            aria-label={triggerLabel}
          >
            <FolderIcon />
            <span className="shrink-0">{label}</span>
            {cwd && <span className="min-w-0 flex-1 truncate text-left font-mono text-xs text-muted-foreground">{cwd}</span>}
            <ChevronDownIcon className="ml-auto text-muted-foreground" />
          </DropdownMenuTrigger>
        )}
        <DropdownMenuContent align="start" className="max-h-96 w-auto min-w-64 max-w-96">
          {sorted.length > 0 && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Projects</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={current?.id ?? ""}
                  onValueChange={(id: string) => {
                    const project = projects.find((p) => p.id === id)
                    if (project && project.root !== cwd) onOpen(project.root)
                  }}
                >
                  {sorted.map((p) => (
                    <DropdownMenuRadioItem key={p.id} value={p.id} title={p.root} closeOnClick>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{p.name}</span>
                        <span className="truncate font-mono text-xs text-muted-foreground">{p.root}</span>
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          {current && (
            <DropdownMenuItem onClick={() => setFoldersOf(current.id)}>
              <FoldersIcon />
              Folders of {current.name}…
              {current.folders.length > 0 && (
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">{current.folders.length + 1}</span>
              )}
            </DropdownMenuItem>
          )}
          {current && (
            <DropdownMenuItem onClick={() => setRenaming(current.name)}>
              <PencilIcon />
              Rename {current.name}…
            </DropdownMenuItem>
          )}
          {current && (
            <DropdownMenuItem
              // Its sessions start in its folder: they would lose their project.
              disabled={sessionCount > 0}
              title={sessionCount > 0 ? `Delete or move its ${sessionCount} session${sessionCount === 1 ? "" : "s"} first` : undefined}
              onClick={() => setDeleting(true)}
            >
              <Trash2Icon />
              Delete {current.name}…
            </DropdownMenuItem>
          )}
          {current && <DropdownMenuSeparator />}
          <DropdownMenuItem
            onClick={() => {
              setName("")
              setNaming(true)
            }}
          >
            <PlusIcon />
            New project…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={fromFolder}>
            <FolderOpenIcon />
            New project with a folder…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              An empty project, with a folder of its own in {projectsFolder}. The projects folder can be
              changed in the app settings.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createEmpty}>
            <Input
              aria-label="Project name"
              placeholder="Name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNaming(false)}>
              Cancel
            </Button>
            <Button onClick={() => createEmpty()} disabled={!name.trim()}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={current !== undefined && renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        {current && renaming !== null && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Rename {current.name}</DialogTitle>
              <DialogDescription>Only the name in Tango changes; its folder keeps its name.</DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (!renaming.trim()) return
                if (renaming.trim() !== current.name) onRename(current.id, renaming.trim())
                setRenaming(null)
              }}
            >
              <Input aria-label="Project name" value={renaming} onChange={(event) => setRenaming(event.target.value)} autoFocus />
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button
                disabled={!renaming.trim()}
                onClick={() => {
                  if (renaming.trim() !== current.name) onRename(current.id, renaming.trim())
                  setRenaming(null)
                }}
              >
                Rename
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={current !== undefined && deleting} onOpenChange={setDeleting}>
        {current && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete {current.name}?</DialogTitle>
              <DialogDescription>
                Tango forgets the project. Nothing is deleted from disk: its folder and the folders linked to it stay
                as they are.
              </DialogDescription>
            </DialogHeader>
            <p className="truncate font-mono text-xs" title={current.root}>
              {current.root}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleting(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  onDelete(current.id)
                  setDeleting(false)
                }}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      {folders.dialog}
      <ProjectFoldersDialog
        project={projects.find((p) => p.id === foldersOf) ?? null}
        onClose={() => setFoldersOf(null)}
        onAdd={onAddFolder}
        onRemove={onRemoveFolder}
      />
    </>
  )
}
