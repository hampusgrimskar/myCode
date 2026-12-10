import { useState } from "react"
import { SettingsIcon } from "lucide-react"

import { ChoiceSelect } from "@/components/choice-select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { InputGroupButton } from "@/components/ui/input-group"
import { describeOption, type ConfigOption } from "@/lib/agent"

interface SessionSettingsProps {
  /** Dialog title, e.g. "Claude Code settings". */
  title: string
  /** The settings not shown in the prompt bar; none hides the button. */
  options: ConfigOption[]
  /** Values cannot be changed (session starting, reply running, ...). */
  locked: boolean
  onOptionChange: (optionId: string, value: string) => void
}

/**
 * Cogwheel button for the prompt bar that opens the agent's other settings (Mode, Fast mode,
 * Agent, ...). A change applies at once to the current conversation.
 */
export function SessionSettings({ title, options, locked, onOptionChange }: SessionSettingsProps) {
  const [open, setOpen] = useState(false)
  if (options.length === 0) return null

  // The tooltip tells the current values without opening the dialog.
  const summary = options.map(describeOption).filter(Boolean).join(" · ")

  return (
    <>
      <InputGroupButton
        type="button"
        size="icon-xs"
        aria-label="Settings"
        aria-haspopup="dialog"
        title={summary ? `Settings: ${summary}` : "Settings"}
        onClick={() => setOpen(true)}
        className="group"
      >
        {/* Turns a bit on hover, back when the pointer leaves (not with reduced motion). */}
        <SettingsIcon className="transition-transform duration-500 ease-out group-hover:rotate-90 motion-reduce:transition-none" />
      </InputGroupButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Apply to this conversation.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {options.map((option) => (
              <div key={option.id} className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-medium">{option.name}</div>
                  {option.description && (
                    <div className="text-muted-foreground text-xs">{option.description}</div>
                  )}
                </div>
                <ChoiceSelect
                  label={option.name}
                  choices={option.choices}
                  value={option.currentId}
                  placeholder="Default"
                  readOnly={locked}
                  onChange={(value) => onOptionChange(option.id, value)}
                  className="w-44 max-w-none shrink-0 justify-between"
                />
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
