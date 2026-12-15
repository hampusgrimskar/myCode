import { useState } from "react"
import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { ChevronDownIcon, StarIcon } from "lucide-react"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import type { Choice, ConfigOption } from "@/lib/agent"
import { useFavouriteAgents } from "@/lib/favourite-models"

interface AgentSelectProps {
  connectorId: string | null
  /** The session's option that picks an agent config (Kiro's Mode, Claude Code's Agent). */
  option: ConfigOption
  /** Read-only rather than disabled: InputGroup dims itself when any child is disabled. */
  readOnly: boolean
  onChange: (value: string) => void
}

// A ghost button, like the prompt bar's icon buttons and the model picker: no border; a background
// on hover and while the list is open.
const TRIGGER =
  "flex h-7 w-fit max-w-48 items-center gap-1.5 rounded-[min(var(--radius-md),12px)] bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground data-popup-open:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-readonly:opacity-50 dark:hover:bg-muted/50 [&_svg]:pointer-events-none [&_svg]:shrink-0"

/**
 * The agent picker of the prompt bar: a search field, then the agents starred in the settings
 * (with a star) and the current one, and "Show more agents…" for the others. Typing searches all
 * of them, also a project's own agents, which cannot be starred. Without stars all are listed.
 */
export function AgentSelect({ connectorId, option, readOnly, onChange }: AgentSelectProps) {
  const { favourites } = useFavouriteAgents()
  const [query, setQuery] = useState("")
  const [all, setAll] = useState(false)
  const starred = (connectorId && favourites[connectorId]) || []
  const short = option.choices.filter((c) => starred.includes(c.id) || c.id === option.currentId)
  const hasMore = starred.length > 0 && short.length < option.choices.length
  const items = query.trim() || all || !hasMore ? option.choices : short
  const current = option.choices.find((c) => c.id === option.currentId) ?? null
  // Claude Code calls it "Agent"; Kiro calls its agent configs "Mode".
  const label = "Agent"

  return (
    <Combobox
      items={items}
      value={current}
      itemToStringLabel={(c: Choice) => c.name}
      isItemEqualToValue={(a: Choice, b: Choice) => a.id === b.id}
      onValueChange={(next: Choice | null) => {
        if (next && next.id !== option.currentId) onChange(next.id)
      }}
      onInputValueChange={(value: string) => setQuery(value)}
      onOpenChange={(open: boolean) => {
        // Short again the next time it opens.
        if (!open) {
          setAll(false)
          setQuery("")
        }
      }}
      readOnly={readOnly}
      // Typing highlights the first match, so Enter picks it.
      autoHighlight
    >
      {/* Base UI's trigger itself, with a chevron of the same size as the model picker's. */}
      <ComboboxPrimitive.Trigger aria-label={label} title={label} className={TRIGGER}>
        <span className={current ? "min-w-0 flex-1 truncate text-left" : "min-w-0 flex-1 truncate text-left text-muted-foreground"}>
          {current?.name ?? "Default"}
        </span>
        <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent side="top" align="end" className="w-72 min-w-(--anchor-width) max-w-80">
        <ComboboxInput showTrigger={false} placeholder="Search agents…" aria-label="Search agents" />
        <ComboboxEmpty>No agent found.</ComboboxEmpty>
        <ComboboxList>
          {(c: Choice) => (
            <ComboboxItem key={c.id} value={c} title={c.description}>
              <span className="min-w-0 truncate">{c.name}</span>
              {starred.includes(c.id) && (
                <StarIcon aria-label="Favourite" className="ml-auto size-3 fill-amber-400 text-amber-400" />
              )}
            </ComboboxItem>
          )}
        </ComboboxList>
        {hasMore && !query.trim() && (
          <div className="border-t p-1">
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="w-full rounded-md px-1.5 py-1 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              {all ? "Show fewer agents" : "Show more agents…"}
            </button>
          </div>
        )}
      </ComboboxContent>
    </Combobox>
  )
}
