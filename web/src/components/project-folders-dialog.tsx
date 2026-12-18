import { useState } from "react"
import { FolderIcon, FolderPlusIcon, XIcon } from "lucide-react"

import { useFolderPicker } from "@/components/folder-picker"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { Project } from "@/lib/agent"

interface ProjectFoldersDialogProps {
  /** The project shown; null closes the dialog. */
  project: Project | null
  onClose: () => void
  onAdd: (id: string, path: string) => void
  onRemove: (id: string, path: string) => void
}

/**
 * The folders of a project: its root, where sessions start, and the folders added to it, which its
 * agents may work in too. A folder is added after the user says they trust it; taking one out
 * deletes nothing.
 */
export function ProjectFoldersDialog({ project, onClose, onAdd, onRemove }: ProjectFoldersDialogProps) {
  /** The folder picked to add, waiting for the user to trust it. */
  const [trusting, setTrusting] = useState<string | null>(null)
  const folders = useFolderPicker({
    title: "Add a folder",
    description: "Its agents may read and change the files in it. Tango adds nothing to it.",
    action: "Add this folder",
  })

  return (
    <>
      <Dialog open={project !== null && trusting === null} onOpenChange={(open) => !open && onClose()}>
        {project && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Folders of {project.name}</DialogTitle>
              <DialogDescription>
                Sessions start in the project's folder. Its agents may work in the added folders too.
              </DialogDescription>
            </DialogHeader>
            <ul aria-label="Project folders" className="flex flex-col gap-1 rounded-lg border p-1">
              <li className="flex min-w-0 items-center gap-2 px-2 py-1.5 text-sm">
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-mono text-xs" title={project.root}>
                  {project.root}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">Project folder</span>
              </li>
              {project.folders.map((folder) => (
                <li key={folder} className="flex min-w-0 items-center gap-2 py-0.5 pr-0.5 pl-2 text-sm">
                  <FolderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs" title={folder}>
                    {folder}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${folder}`}
                    title="Remove from the project (nothing is deleted)"
                    onClick={() => onRemove(project.id, folder)}
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              The open session starts again with the change. A session that is replying gets it when it
              starts again.
            </p>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => folders.pick(project.root, (path) => setTrusting(path))}
              >
                <FolderPlusIcon />
                Add folder…
              </Button>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={project !== null && trusting !== null} onOpenChange={(open) => !open && setTrusting(null)}>
        {project && trusting && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Do you trust this folder?</DialogTitle>
              <DialogDescription>
                The agents of {project.name} may read and change the files in it, and run commands there.
              </DialogDescription>
            </DialogHeader>
            <p className="truncate font-mono text-xs" title={trusting}>
              {trusting}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setTrusting(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  onAdd(project.id, trusting)
                  setTrusting(null)
                }}
              >
                Trust and add
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      {folders.dialog}
    </>
  )
}
