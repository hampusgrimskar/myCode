import { memo, useState } from "react"
import { ChevronRightIcon, XIcon } from "lucide-react"

import { ThoughtEntry } from "@/components/thought-entry"
import { ToolCallEntry } from "@/components/tool-call-entry"
import { Spinner } from "@/components/ui/spinner"
import { callFailed, callLabel, callRunning, summarizeCalls, type GroupEntry } from "@/lib/tool-groups"
import { cn } from "@/lib/utils"

interface ToolGroupProps {
  /** A run of tool calls with the thoughts next to them (lib/tool-groups.ts). */
  entries: GroupEntry[]
  /** The run is still going: the reply runs and nothing but tool calls and thoughts came after it. */
  live: boolean
  /** Entries that arrive while the group is on screen rise and fade in (.chat-enter), as other
   * messages do; not while a history is replayed. */
  animate?: boolean
  onAnswerPermission: (id: string, optionId: string | null) => void
}

/**
 * A run of tool calls and the thoughts next to them. While it goes on, its calls show one by
 * one, joined by a line on the left; once the agent writes after it (or the reply ends), it folds
 * into one line saying what it did ("Read 2 files, ran 3 commands"), which opens it again.
 */
export const ToolGroup = memo(
  ToolGroupView,
  (a, b) =>
    a.live === b.live &&
    a.animate === b.animate &&
    a.onAnswerPermission === b.onAnswerPermission &&
    a.entries.length === b.entries.length &&
    a.entries.every((entry, i) => entry === b.entries[i])
)

function ToolGroupView({ entries, live, animate = false, onAnswerPermission }: ToolGroupProps) {
  const calls = entries.flatMap((e) => (e.role === "tool" ? [e.call] : []))
  const failed = calls.filter(callFailed).length
  const running = calls.findLast(callRunning)
  // null: the user has not opened or folded it.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? live
  // The calls stay in the page while they fold (the height animates to 0), then leave it.
  const [rendered, setRendered] = useState(open)
  if (open && !rendered) setRendered(true)
  // The entries the group had when it appeared (it fades in as a whole); later ones fade in alone.
  const [initial] = useState(entries.length)

  return (
    <div role="group" aria-label={calls.length === 1 ? "1 tool call" : `${calls.length} tool calls`} className="flex flex-col">
      {!live && (
        // The summary with a thin rule under it, across the column: the run is a break between
        // messages.
        <div className="flex min-w-0 flex-col gap-1.5">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setChosen(!open)}
            className="flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded text-left text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
              <span className="shrink-0">{summarizeCalls(calls)}</span>
            {running && (
              <span className="flex min-w-0 items-center gap-1 text-xs">
                <Spinner className="size-3.5 shrink-0 motion-reduce:animate-none" aria-hidden />
                <span className="truncate">{callLabel(running)}</span>
              </span>
            )}
            {failed > 0 && (
              <span className="flex shrink-0 items-center gap-1 text-destructive">
                <XIcon className="size-3.5" aria-hidden />
                {failed} failed
              </span>
            )}
            <ChevronRightIcon
              className={cn(
                "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
                open && "rotate-90"
              )}
              aria-hidden
            />
          </button>
          <span aria-hidden className="h-px bg-border" />
        </div>
      )}
      {(open || rendered) && (
        <div
          inert={!open}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && !open) setRendered(false)
          }}
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
            open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          )}
        >
          <div className="min-h-0 overflow-hidden">
            <div className={cn("flex flex-col gap-1.5 border-l-2 pl-3", !live && "mt-1.5")}>
              {entries.map((entry, i) => (
                <div key={entry.role === "tool" ? entry.call.id : `thought-${i}`} className={cn(animate && i >= initial && "chat-enter")}>
                  {entry.role === "tool" ? (
                    <ToolCallEntry call={entry.call} permission={entry.permission} onAnswer={onAnswerPermission} />
                  ) : (
                    <ThoughtEntry
                      text={entry.text}
                      started={entry.started}
                      updated={entry.updated}
                      // The newest entry of a live run may still be thought.
                      active={live && i === entries.length - 1}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
