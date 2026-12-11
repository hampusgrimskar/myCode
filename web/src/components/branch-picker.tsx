import { useState } from "react"
import { GitBranchIcon, PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { BranchCreateInfo } from "@/lib/agent"

interface BranchPickerProps {
  /** Current branch, or the short commit hash when HEAD is detached. */
  branch: string
  /** Local branches to switch to. */
  branches: string[]
  /** Remote branches without a local one ("origin/feat"): switching creates the local branch. */
  remoteBranches: string[]
  /** True while a reply runs or a session starts. */
  disabled: boolean
  onSwitch: (branch: string) => void
  /** How creating a branch stands (the dialog shows its error and closes when it is made). */
  create: BranchCreateInfo
  onCreate: (name: string) => void
  /** The name is being edited or the dialog closed: forget the last error. */
  onCreateEdit: () => void
}

/**
 * The git branch of the working directory; a list with a search field: picking a local branch
 * runs `git switch`, picking a remote one creates a local branch that tracks it, and "New
 * branch…" creates one at the current commit and switches to it.
 */
export function BranchPicker({
  branch,
  branches,
  remoteBranches,
  disabled,
  onSwitch,
  create,
  onCreate,
  onCreateEdit,
}: BranchPickerProps) {
  const [listOpen, setListOpen] = useState(false)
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
  const groups = [
    { value: "Local branches", items: branches },
    ...(remoteBranches.length > 0
      ? [{ value: "Remote branches", items: remoteBranches }]
      : []),
  ]
  return (
    <>
      <Combobox
        items={groups}
        value={branch}
        open={listOpen}
        onOpenChange={setListOpen}
        onValueChange={(next) => {
          if (typeof next === "string" && next !== branch) onSwitch(next)
        }}
        disabled={disabled}
      >
        <ComboboxTrigger
          aria-label={`Git branch: ${branch}. Switch branch`}
          title="Git branch: click to switch"
          className="inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md px-1 font-mono text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          <GitBranchIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{branch}</span>
        </ComboboxTrigger>
        <ComboboxContent className="w-72 min-w-72">
          <ComboboxInput
            showTrigger={false}
            placeholder="Search branches…"
            aria-label="Search branches"
          />
          <ComboboxEmpty>No branches found.</ComboboxEmpty>
          <ComboboxList>
            {(group: (typeof groups)[number]) => (
              <ComboboxGroup key={group.value} items={group.items}>
                <ComboboxLabel>{group.value}</ComboboxLabel>
                <ComboboxCollection>
                  {(item: string) => (
                    <ComboboxItem
                      key={item}
                      value={item}
                      className="font-mono text-xs"
                    >
                      {item}
                    </ComboboxItem>
                  )}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
          <div className="border-t p-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => {
                setListOpen(false)
                onCreateEdit()
                setOpen(true)
              }}
            >
              <PlusIcon aria-hidden />
              New branch…
            </Button>
          </div>
        </ComboboxContent>
      </Combobox>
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
