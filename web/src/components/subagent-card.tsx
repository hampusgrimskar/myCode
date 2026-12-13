import { useEffect, useState } from "react"
import { BotIcon, CheckIcon, ChevronRightIcon, CircleCheckIcon, CircleSlashIcon, XIcon } from "lucide-react"

import { Markdown } from "@/components/markdown"
import { ToolCallEntry } from "@/components/tool-call-entry"
import { Spinner } from "@/components/ui/spinner"
import { isSubagentActive, subagentWaiting, type Subagent } from "@/lib/agent"
import { cn } from "@/lib/utils"

/** The time now, updated every second while `ticking`. */
function useNow(ticking: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return now
}

/** "12 s", "2 min 5 s". */
export function duration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

/** Its title, or what it is, for headings. */
export const subagentTitle = (subagent: Subagent) =>
  subagent.title ?? subagent.description ?? "Subagent"

/** What it is doing now: its newest tool call, reasoning or reply. */
function currentStep(subagent: Subagent) {
  const last = subagent.entries.at(-1)
  if (!last) return "Starting…"
  if (last.role === "tool") return last.call.command ?? last.call.path ?? last.call.title
  if (last.role === "thought") return "Thinking…"
  if (last.role === "agent") return "Writing…"
  return null
}

/** Running · 12 s / Needs approval / Done · 3 tool calls · 18 s / Stopped / Failed. */
export function SubagentStatus({ subagent }: { subagent: Subagent }) {
  const active = isSubagentActive(subagent)
  const now = useNow(active && subagent.started !== null)
  const tools = subagent.entries.filter((e) => e.role === "tool").length
  const took =
    subagent.started !== null ? duration((subagent.ended ?? now) - subagent.started) : null
  const facts = (...parts: Array<string | null>) => parts.filter(Boolean).join(" · ")
  const toolCount = tools > 0 ? `${tools} tool call${tools === 1 ? "" : "s"}` : null

  if (subagentWaiting(subagent)) {
    return (
      <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
        <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
        Needs approval
      </span>
    )
  }
  if (active) {
    return (
      <span className="flex items-center gap-1">
        <Spinner className="size-3.5 motion-reduce:animate-none" aria-hidden />
        {facts("Running", took)}
      </span>
    )
  }
  if (subagent.state === "idle" && subagent.stopReason === "cancelled") {
    return (
      <span className="flex items-center gap-1">
        <CircleSlashIcon className="size-3.5" aria-hidden /> {facts("Stopped", toolCount, took)}
      </span>
    )
  }
  if (subagent.state === "idle" && (subagent.stopReason === "error" || subagent.stopReason === "refusal")) {
    return (
      <span className="flex items-center gap-1 text-destructive">
        <XIcon className="size-3.5" aria-hidden /> {facts("Failed", toolCount, took)}
      </span>
    )
  }
  if (subagent.state === "idle") {
    return (
      <span className="flex items-center gap-1">
        <CheckIcon className="size-3.5" aria-hidden /> {facts("Done", toolCount, took)}
      </span>
    )
  }
  return <span>{facts(toolCount, took)}</span>
}

/** Its state as one small icon, for lists: working, waiting for the user, done, stopped, failed. */
export function SubagentStatusIcon({ subagent }: { subagent: Subagent }) {
  if (subagentWaiting(subagent)) {
    return <span className="m-1 size-2 shrink-0 rounded-full bg-amber-500" aria-label="Needs approval" />
  }
  if (isSubagentActive(subagent)) {
    return <Spinner className="size-3.5 text-muted-foreground motion-reduce:animate-none" aria-label="Running" />
  }
  if (subagent.state !== "idle") return <span className="size-3.5 shrink-0" aria-hidden />
  if (subagent.stopReason === "cancelled") {
    return <CircleSlashIcon className="size-3.5 text-muted-foreground" aria-label="Stopped" />
  }
  if (subagent.stopReason === "error" || subagent.stopReason === "refusal") {
    return <XIcon className="size-3.5 text-destructive" aria-label="Failed" />
  }
  return <CircleCheckIcon className="size-3.5 text-muted-foreground" aria-label="Done" />
}

interface SubagentCardProps {
  subagent: Subagent
  /** It is the one shown in the right panel. */
  selected: boolean
  onOpen: (id: string) => void
  onAnswerPermission: (id: string, optionId: string | null) => void
}

/**
 * A subagent in the conversation that started it: what it does and how it stands, its current
 * step while it works, its questions to the user, and its result once it is done. A click shows
 * its whole conversation in the right panel.
 */
export function SubagentCard({ subagent, selected, onOpen, onAnswerPermission }: SubagentCardProps) {
  const active = isSubagentActive(subagent)
  const title = subagentTitle(subagent)
  // Its open questions are answered here too, without opening the panel.
  const asking = subagent.entries.filter(
    (e) => e.role === "tool" && e.permission !== null && e.permission.answer === null
  )
  // What it does now, unless its question below says it already.
  const step = active && asking.length === 0 ? currentStep(subagent) : null
  return (
    <div
      role="group"
      aria-label={`Subagent: ${title}`}
      className={cn(
        "rounded-lg border",
        selected && "border-ring",
        subagentWaiting(subagent) && "border-amber-500/60"
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(subagent.id)}
        title="Show its work in the side panel"
        className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <BotIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate">{title}</span>
            {subagent.description && subagent.description !== title && (
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {subagent.description}
              </span>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="shrink-0">
              <SubagentStatus subagent={subagent} />
            </span>
            {step && (
              <>
                <span aria-hidden>·</span>
                <span className="min-w-0 truncate font-mono">{step}</span>
              </>
            )}
          </span>
        </span>
        <ChevronRightIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {asking.length > 0 && (
        <div className="flex flex-col gap-2 border-t px-3 py-2">
          {asking.map(
            (e) =>
              e.role === "tool" && (
                <ToolCallEntry
                  key={e.call.id}
                  call={e.call}
                  permission={e.permission}
                  onAnswer={onAnswerPermission}
                />
              )
          )}
        </div>
      )}
      {!active && subagent.result && (
        <details className="group border-t">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon
              className="size-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
            Result
          </summary>
          <div className="px-3 pb-3 pl-9">
            <Markdown text={subagent.result} images />
          </div>
        </details>
      )}
      {subagent.error && (
        <div role="alert" className="border-t px-3 py-1.5 pl-9 text-xs text-destructive">
          {subagent.error}
        </div>
      )}
    </div>
  )
}
