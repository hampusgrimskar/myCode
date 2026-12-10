import type { ReactNode } from "react"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { Choice } from "@/lib/agent"
import { cn } from "@/lib/utils"

export interface ChoiceSelectProps {
  label: string
  choices: Choice[]
  value: string | null
  placeholder: string
  /** Read-only rather than disabled: InputGroup dims itself when any child is disabled. */
  readOnly: boolean
  onChange: (id: string) => void
  /** Shown before the value, e.g. to tell "high" (effort) apart from a model name. */
  icon?: ReactNode
  /** Classes for the trigger, e.g. a width. */
  className?: string
}

export function ChoiceSelect({
  label,
  choices,
  value,
  placeholder,
  readOnly,
  onChange,
  icon,
  className,
}: ChoiceSelectProps) {
  return (
    <Select
      items={choices.map((c) => ({ value: c.id, label: c.name }))}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string" && next !== value) onChange(next)
      }}
      readOnly={readOnly}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        title={label}
        className={cn("max-w-48 data-readonly:opacity-50", className)}
      >
        {icon}
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-80 w-auto max-w-80">
        {choices.map((c) => (
          <SelectItem key={c.id} value={c.id} title={c.description}>
            {c.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
