import { useState } from "react"
import { BrainIcon, ChevronRightIcon } from "lucide-react"

import { Markdown } from "@/components/markdown"
import { useSmoothText } from "@/lib/use-smooth-text"
import { cn } from "@/lib/utils"

/** "Thought for 3 s" from the times of the first and last chunk; "Thought" without them. */
function summary(started: number | null, updated: number | null) {
  if (started === null || updated === null) return "Thought"
  const seconds = Math.max(1, Math.round((updated - started) / 1000))
  return seconds < 60
    ? `Thought for ${seconds} s`
    : `Thought for ${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

/**
 * The model's reasoning, folded to one line ("Thought for 3 s"); a click shows it. While the
 * model is still thinking the line says so. Reasoning that streams on screen is revealed at a
 * steady pace, like reply text, and the line fades to its summary when the thinking ends.
 */
export function ThoughtEntry({
  text,
  started,
  updated,
  active,
}: {
  text: string
  started: number | null
  updated: number | null
  /** The model is still thinking (this is the newest entry of a running reply). */
  active: boolean
}) {
  const [open, setOpen] = useState(false)
  const shown = useSmoothText(text, active)
  // Seen thinking: the summary that follows fades in (not for a thought that was already done).
  const [wasActive, setWasActive] = useState(active)
  if (active && !wasActive) setWasActive(true)
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-fit items-center gap-1.5 rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <BrainIcon className="size-3.5 shrink-0" aria-hidden />
        <span
          key={active ? "thinking" : "done"}
          className={cn(active ? "shimmer motion-reduce:shimmer-none" : wasActive && "fade-in")}
        >
          {active ? "Thinking…" : summary(started, updated)}
        </span>
        <ChevronRightIcon
          className={cn(
            "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
            open && "rotate-90"
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div className="border-l-2 pl-3 text-xs text-muted-foreground">
          <Markdown text={shown} />
        </div>
      )}
    </div>
  )
}
