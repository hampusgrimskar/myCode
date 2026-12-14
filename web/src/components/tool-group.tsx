import { memo, useState } from "react"
import { CheckIcon, ChevronRightIcon, XIcon } from "lucide-react"

import { ThoughtEntry } from "@/components/thought-entry"
import { ToolCallEntry } from "@/components/tool-call-entry"
import { Spinner } from "@/components/ui/spinner"
import { callFailed, callLabel, callRunning, summarizeCalls, type GroupEntry } from "@/lib/tool-groups"
import { cn } from "@/lib/utils"

interface ToolGroupProps {
  /** Two or more tool calls in a row, with the thoughts between them (lib/tool-groups.ts). */
  entries: GroupEntry[]
  onAnswerPermission: (id: string, optionId: string | null) => void
}

/**
 * A run of tool calls (and the thoughts between them) as one row: what they did ("Read 2 files, ran 3 commands") and their
 * status; opens to the usual entries. While a call runs, the row names it. A group with a failed
 * call opens by itself, until the user folds it.
 */
export const ToolGroup = memo(
  ToolGroupView,
  (a, b) =>
    a.onAnswerPermission === b.onAnswerPermission &&
    a.entries.length === b.entries.length &&
    a.entries.every((entry, i) => entry === b.entries[i])
)

function ToolGroupView({ entries, onAnswerPermission }: ToolGroupProps) {
  const calls = entries.flatMap((e) => (e.role === "tool" ? [e.call] : []))
  const failed = calls.filter(callFailed).length
  const running = calls.findLast(callRunning)
  // null: the user has not opened or folded it.
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? failed > 0

  return (
    <div role="group" aria-label={calls.length === 1 ? "1 tool call" : `${calls.length} tool calls`} className="rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setChosen(!open)}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ChevronRightIcon
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-90"
          )}
          aria-hidden
        />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="shrink-0">{summarizeCalls(calls)}</span>
          {running && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">{callLabel(running)}</span>
          )}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {running ? (
            <span className="flex items-center gap-1">
              <Spinner className="size-3.5 motion-reduce:animate-none" aria-hidden /> Running
            </span>
          ) : failed > 0 ? (
            // Only the icon: the group opens by itself, so the failed call shows.
            <span title={`${failed} failed`} className="flex items-center text-destructive">
              <XIcon className="size-3.5" aria-hidden />
              <span className="sr-only">{failed} failed</span>
            </span>
          ) : (
            <span title="Done" className="flex items-center">
              <CheckIcon className="size-3.5" aria-hidden />
              <span className="sr-only">Done</span>
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t p-2">
          {entries.map((entry, i) =>
            entry.role === "tool" ? (
              <ToolCallEntry
                key={entry.call.id}
                call={entry.call}
                permission={entry.permission}
                onAnswer={onAnswerPermission}
              />
            ) : (
              // Only finished thoughts are in a group: a tool call came after them.
              <ThoughtEntry
                key={`thought-${i}`}
                text={entry.text}
                started={entry.started}
                updated={entry.updated}
                active={false}
              />
            )
          )}
        </div>
      )}
    </div>
  )
}
