import { GitBranchIcon } from "lucide-react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

interface BranchPickerProps {
  /** Current branch, or the short commit hash when HEAD is detached. */
  branch: string
  /** Local branches to switch to. */
  branches: string[]
  /** True while a reply runs or a session starts. */
  disabled: boolean
  onSwitch: (branch: string) => void
}

/** The git branch of the working directory; picking another one runs `git switch`. */
export function BranchPicker({
  branch,
  branches,
  disabled,
  onSwitch,
}: BranchPickerProps) {
  // A detached HEAD (commit hash) is not a branch, but is still shown as the current value.
  const items = branches.includes(branch) ? branches : [branch, ...branches]
  return (
    <Select
      items={items.map((b) => ({ value: b, label: b }))}
      value={branch}
      onValueChange={(next) => {
        if (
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
      </SelectContent>
    </Select>
  )
}
