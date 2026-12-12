import { useEffect, useRef } from "react"

import { cn } from "@/lib/utils"

/** One suggestion of the list above the prompt box. */
export interface Suggestion {
  value: string
  label: string
  detail?: string
}

/** The list above the prompt box (slash commands, files), steered from the textarea. */
export function SuggestionMenu({
  label,
  items,
  index,
  onPick,
}: {
  label: string
  items: Suggestion[]
  index: number
  onPick: (item: Suggestion) => void
}) {
  const active = useRef<HTMLLIElement>(null)
  // A block body: newer browsers return a promise here, which React would take for a cleanup.
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" })
  }, [index])
  return (
    <ul
      role="listbox"
      aria-label={label}
      className="absolute bottom-full left-0 z-20 mb-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      {items.map((item, i) => (
        <li
          key={item.value}
          ref={i === index ? active : undefined}
          role="option"
          aria-selected={i === index}
          // Before the textarea loses the focus.
          onMouseDown={(event) => {
            event.preventDefault()
            onPick(item)
          }}
          className={cn(
            "flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1",
            i === index ? "bg-accent text-accent-foreground" : "hover:bg-muted"
          )}
        >
          <span className="shrink-0 font-mono">{item.label}</span>
          {item.detail && <span className="min-w-0 truncate text-xs text-muted-foreground">{item.detail}</span>}
        </li>
      ))}
    </ul>
  )
}
