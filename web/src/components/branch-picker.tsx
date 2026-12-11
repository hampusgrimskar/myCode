import { useState } from "react"
import { GitBranchIcon, PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { BranchCreateInfo } from "@/lib/agent"

interface BranchPickerProps {
  /** Current branch, or the short commit hash when HEAD is detached. */
  branch: string
  /** Local branches to switch to. */
  branches: string[]
  /** True while a reply runs or a session starts. */
  disabled: boolean
  onSwitch: (branch: string) => void
  /** How creating a branch stands (the dialog shows its error and closes when it is made). */
  create: BranchCreateInfo
  onCreate: (name: string) => void
  /** The name is being edited or the dialog closed: forget the last error. */
  onCreateEdit: () => void
}

/** Not a branch name (git forbids spaces): marks the "New branch" entry in the list. */
const NEW_BRANCH = "new branch"

/**
 * The git branch of the working directory; picking another one runs `git switch`, and "New
 * branch…" creates one at the current commit and switches to it.
 */
export function BranchPicker({
  branch,
  branches,
  disabled,
  onSwitch,
  create,
  onCreate,
  onCreateEdit,
}: BranchPickerProps) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  // The dialog closes when the branch it asked for has been made.
  const [madeAt, setMadeAt] = useState(create.count)
  if (madeAt !== create.count) {
    setMadeAt(create.count)
    if (open) {
      setOpen(false)
      setName("")
    }
  }
  const creating = create.status === "creating"
  const submit = () => {
    if (!creating && name.trim() && !disabled) onCreate(name.trim())
  }
  // A detached HEAD (commit hash) is not a branch, but is still shown as the current value.
  const items = branches.includes(branch) ? branches : [branch, ...branches]
  return (
    <>
      <Select
        items={items.map((b) => ({ value: b, label: b }))}
        value={branch}
        onValueChange={(next) => {
          if (next === NEW_BRANCH) {
            onCreateEdit()
            setOpen(true)
          } else if (
            typeof next === "string" &&
            next !== branch &&
            branches.includes(next)
          )
            onSwitch(next)
        }}
        disabled={disabled}
      >
        <SelectTrigger
          size="sm"
          aria-label={`Git branch: ${branch}. Switch branch`}
          title="Git branch: click to switch"
          className="h-6 max-w-full min-w-0 gap-1 border-transparent px-1 font-mono text-xs text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent"
        >
          <GitBranchIcon className="size-3.5 shrink-0" aria-hidden />
          <SelectValue className="truncate" />
        </SelectTrigger>
        <SelectContent className="max-h-80 w-auto max-w-96">
          {items.map((b) => (
            <SelectItem
              key={b}
              value={b}
              disabled={!branches.includes(b)}
              className="font-mono text-xs"
            >
              {b}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={NEW_BRANCH} className="text-xs">
            <PlusIcon aria-hidden />
            New branch…
          </SelectItem>
        </SelectContent>
      </Select>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) onCreateEdit()
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <DialogHeader>
              <DialogTitle>New branch</DialogTitle>
              <DialogDescription>
                Created at the current commit
                {branch ? ` (${branch})` : ""} and switched to. Your uncommitted
                changes come along.
              </DialogDescription>
            </DialogHeader>
            <Input
              aria-label="Branch name"
              placeholder="feature/my-change"
              autoFocus
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                onCreateEdit()
              }}
              className="font-mono"
            />
            {create.status === "error" && (
              <p role="alert" className="text-xs text-destructive">
                {create.error}
              </p>
            )}
            <DialogFooter>
              <Button
                type="submit"
                disabled={creating || !name.trim() || disabled}
              >
                {creating ? "Creating…" : "Create branch"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
