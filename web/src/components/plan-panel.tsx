import { Popover } from "@base-ui/react/popover"
import { CheckIcon, CircleIcon, ListTodoIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { PlanStep, Usage } from "@/lib/agent"
import { nearestLimit, resetText, type QuotaPool } from "@/lib/quota"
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

export const tokens = (n: number) =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

/** The cost line: "$0.50" for USD, else "0.10 credits". */
export const costText = (cost: NonNullable<Usage["cost"]>) =>
  cost.currency === "USD" ? `$${cost.amount.toFixed(2)}` : `${cost.amount.toFixed(2)} ${cost.currency}`

/**
 * How full the context window is, as a small ring in the prompt bar that fills clockwise: blue up to
 * 50%, yellow above, red above 80%. Hovering it shows the figure; clicking it opens the settings
 * dialog, which has the details (`onOpen`).
 */
export function ContextUsage({ usage, onOpen }: { usage: Usage | null; onOpen: () => void }) {
  if (!usage) return null
  // One decimal (Kiro reports e.g. 3.63), none when it is a whole number.
  const exact = `${Number(usage.percent.toFixed(1))}%`
  const counts = usage.used !== null && usage.size !== null ? `${tokens(usage.used)} of ${tokens(usage.size)} tokens` : null
  const label = `Context window: ${exact} used${counts ? `, ${counts}` : ""}. Open the settings for details.`
  // A circle of radius 6 around the middle of a 16 px square: a grey track, and the used share
  // drawn over it from the top.
  const circumference = 2 * Math.PI * 6
  const share = Math.min(100, Math.max(0, usage.percent))
  const filled = (share / 100) * circumference
  const color =
    share > 80
      ? "text-red-500 dark:text-red-400"
      : share > 50
        ? "text-yellow-500 dark:text-yellow-400"
        : "text-blue-500 dark:text-blue-400"
  return (
    // The app's tooltip, not `title`: it shows at once (300 ms) and also on keyboard focus.
    <Tooltip>
      <TooltipTrigger
        delay={300}
        render={
          // A ghost button like its neighbours (Button variant "ghost").
          <button
            type="button"
            aria-label={label}
            aria-haspopup="dialog"
            onClick={onOpen}
            className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[calc(var(--radius)-3px)] outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-muted/50"
          />
        }
      >
        <svg viewBox="0 0 16 16" className="size-4 -rotate-90" aria-hidden>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted-foreground/30" />
          {filled > 0 && (
            <circle
              cx="8"
              cy="8"
              r="6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray={`${filled} ${circumference}`}
              className={color}
            />
          )}
        </svg>
      </TooltipTrigger>
      <TooltipContent side="top">
        <span className="block font-medium tabular-nums">{exact} of the context window used</span>
        {counts && <span className="block tabular-nums opacity-70">{counts}</span>}
        <span className="block opacity-70">Click for details</span>
      </TooltipContent>
    </Tooltip>
  )
}

/** "5-hour limit 85% · resets in 20 min" above the prompt box once a plan limit is close. */
export function QuotaWarning({ pools }: { pools: QuotaPool[] }) {
  const meter = nearestLimit(pools)
  if (!meter) return null
  const reached = meter.status === "exceeded" || (meter.usedPercent ?? 0) >= 100
  const reset = meter.resetsAt ? `, resets ${resetText(meter.resetsAt)}` : ""
  return (
    <span
      title={`${meter.label}: ${reached ? "reached" : `${Math.round(meter.usedPercent ?? 0)}% used`}${reset}. Details under Settings.`}
      className={cn(
        "shrink-0 px-1 text-xs tabular-nums",
        reached ? "text-destructive" : "text-amber-600 dark:text-amber-400"
      )}
    >
      {meter.label} {reached ? "reached" : `${Math.round(meter.usedPercent ?? 0)}%`}
      {meter.resetsAt && <span className="text-muted-foreground"> · resets {resetText(meter.resetsAt)}</span>}
    </span>
  )
}
