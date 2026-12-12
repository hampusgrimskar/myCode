import { useState } from "react"
import { CheckIcon, ChevronRightIcon, CircleIcon, ListTodoIcon } from "lucide-react"

import { Spinner } from "@/components/ui/spinner"
import type { PlanStep, Usage } from "@/lib/agent"
import { cn } from "@/lib/utils"

/** The agent's task list above the prompt: one line with the step under way; a click shows all. */
export function PlanPanel({ plan, running }: { plan: PlanStep[]; running: boolean }) {
  const [open, setOpen] = useState(false)
  const done = plan.filter((s) => s.status === "completed").length
  const current = plan.find((s) => s.status === "in_progress") ?? plan.find((s) => s.status === "pending")
  // A finished list is of no use once the reply is over.
  if (plan.length === 0 || (done === plan.length && !running)) return null
  return (
    <section aria-label="Plan" className="mb-2 rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ListTodoIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="shrink-0">
          Plan {done}/{plan.length}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{!open && current?.content}</span>
        <ChevronRightIcon
          className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-90")}
          aria-hidden
        />
      </button>
      {open && (
        <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto border-t px-3 py-2">
          {plan.map((step, i) => (
            <li key={i} className="flex items-start gap-2">
              {step.status === "completed" ? (
                <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-label="Done" />
              ) : step.status === "in_progress" && running ? (
                <Spinner className="mt-0.5 size-3.5 shrink-0 motion-reduce:animate-none" aria-label="In progress" />
              ) : (
                <CircleIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="To do" />
              )}
              <span className={cn(step.status === "completed" && "text-muted-foreground line-through")}>
                {step.content}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const tokens = (n: number) =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

/** "12% context", with the numbers and the cost in the tooltip. */
export function ContextUsage({ usage }: { usage: Usage | null }) {
  if (!usage) return null
  const percent = Math.round(usage.percent)
  const counts =
    usage.used !== null && usage.size !== null
      ? `${tokens(usage.used)} of ${tokens(usage.size)} tokens in the context window`
      : `${percent}% of the context window is used`
  const cost = usage.cost ? ` · ${usage.cost.amount.toFixed(2)} ${usage.cost.currency} this session` : ""
  return (
    <span
      title={`${counts}${cost}`}
      className={cn(
        "shrink-0 text-xs text-muted-foreground",
        percent >= 80 && "text-amber-600 dark:text-amber-400"
      )}
    >
      {percent}% context
    </span>
  )
}
