import type { ReactNode } from "react"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox"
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
  /** A search field above the list, for long lists (e.g. many agents). */
  searchable?: boolean
}

// The look of SelectTrigger (size "sm"), for the searchable variant.
const TRIGGER =
  "flex w-fit items-center justify-between gap-1.5 rounded-[min(var(--radius-md),10px)] border border-input bg-transparent h-7 py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-readonly:opacity-50 dark:bg-input/30 dark:hover:bg-input/50 [&_svg]:pointer-events-none [&_svg]:shrink-0"

export function ChoiceSelect({
  label,
  choices,
  value,
  placeholder,
  readOnly,
  onChange,
  icon,
  className,
  searchable = false,
}: ChoiceSelectProps) {
  if (searchable) {
    const current = choices.find((c) => c.id === value) ?? null
    return (
      <Combobox
        items={choices}
        value={current}
        itemToStringLabel={(c: Choice) => c.name}
        isItemEqualToValue={(a: Choice, b: Choice) => a.id === b.id}
        onValueChange={(next: Choice | null) => {
          if (next && next.id !== value) onChange(next.id)
        }}
        readOnly={readOnly}
        // Typing highlights the first match, so Enter picks it.
        autoHighlight
      >
        <ComboboxTrigger aria-label={label} title={label} className={cn(TRIGGER, "max-w-48", className)}>
          {icon}
          <span className={cn("min-w-0 flex-1 truncate text-left", !current && "text-muted-foreground")}>
            {current?.name ?? placeholder}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="w-72 min-w-(--anchor-width) max-w-80">
          <ComboboxInput showTrigger={false} placeholder="Search…" aria-label={`Search ${label}`} />
          <ComboboxEmpty>Nothing found.</ComboboxEmpty>
          <ComboboxList>
            {(c: Choice) => (
              <ComboboxItem key={c.id} value={c} title={c.description}>
                <span className="truncate">{c.name}</span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    )
  }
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
