import { Popover } from "@base-ui/react/popover"
import { CheckIcon, CircleIcon, ListTodoIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { PlanStep, Usage } from "@/lib/agent"
import { cn } from "@/lib/utils"

/**
 * The agent's task list, as a small button in the row above the prompt ("1/3 · the step under
 * way"); the whole list opens above it, over the conversation, so it takes no room of its own.
 */
export function PlanButton({ plan, running }: { plan: PlanStep[]; running: boolean }) {
  const done = plan.filter((s) => s.status === "completed").length
  const current = plan.find((s) => s.status === "in_progress") ?? plan.find((s) => s.status === "pending")
  // A finished list is of no use once the reply is over.
  if (plan.length === 0 || (done === plan.length && !running)) return null
  return (
    <Popover.Root>
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="min-w-0 shrink text-muted-foreground hover:text-foreground"
            title="Show the agent's plan"
          />
        }
      >
        <ListTodoIcon />
        <span className="shrink-0">
          Plan {done}/{plan.length}
        </span>
        {current && <span className="min-w-0 truncate font-normal">· {current.content}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={6} className="z-50">
          <Popover.Popup
            aria-label="Plan"
            className="w-[min(28rem,calc(100vw-2rem))] rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
          >
            <p className="mb-2 text-xs text-muted-foreground">
              Plan · {done} of {plan.length} done
            </p>
            <ul className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
              {plan.map((step, i) => (
                <li key={i} className="flex items-start gap-2">
                  {step.status === "completed" ? (
                    <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-label="Done" />
                  ) : step.status === "in_progress" && running ? (
                    <Spinner className="mt-0.5 size-3.5 shrink-0 motion-reduce:animate-none" aria-label="In progress" />
                  ) : (
                    <CircleIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="To do" />
                  )}
                  <span
                    className={cn(
                      step.status === "completed" && "text-muted-foreground line-through",
                      step.status === "in_progress" && "font-medium"
                    )}
                  >
                    {step.content}
                  </span>
                </li>
              ))}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

const tokens = (n: number) =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

/**
 * "12% context", with the numbers and the cost in the tooltip. From 80% on it turns amber and,
 * if the agent can shorten the conversation, offers to.
 */
export function ContextUsage({ usage, onCompact }: { usage: Usage | null; onCompact?: () => void }) {
  if (!usage) return null
  const percent = Math.round(usage.percent)
  const counts =
    usage.used !== null && usage.size !== null
      ? `${tokens(usage.used)} of ${tokens(usage.size)} tokens in the context window`
      : `${percent}% of the context window is used`
  const cost = usage.cost ? ` · ${usage.cost.amount.toFixed(2)} ${usage.cost.currency} this session` : ""
  const full = percent >= 80
  return (
    <span className="flex shrink-0 items-center gap-1">
      <span
        title={`${counts}${cost}`}
        className={cn("text-xs text-muted-foreground", full && "text-amber-600 dark:text-amber-400")}
      >
        {percent}% context
      </span>
      {full && onCompact && (
        <Button
          variant="ghost"
          size="xs"
          title="Send /compact: the agent summarizes the conversation to free up the context window"
          onClick={onCompact}
          className="text-amber-600 hover:text-amber-700 dark:text-amber-400"
        >
          Compact
        </Button>
      )}
    </span>
  )
}
