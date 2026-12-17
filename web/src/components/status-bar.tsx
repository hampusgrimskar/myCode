import type { ReactNode } from "react"

import { tokens } from "@/components/plan-panel"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Usage } from "@/lib/agent"
import { highestLimit, QUOTA_WARNING, resetText, type QuotaPool } from "@/lib/quota"
import { cn } from "@/lib/utils"

/**
 * The bar along the bottom of the window, like VS Code's: the workspace (branch, changes, files
 * outside git) on the left, how much room is left (plan limit, context window) on the right.
 * Things about the current reply (the plan, the notification prompt) stay above the prompt box.
 */
export function StatusBar({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <footer
      aria-label="Status"
      className="flex h-7 shrink-0 items-center gap-1 border-t border-sidebar-border bg-sidebar px-3 islands:border-t-0 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 items-center gap-1">{left}</div>
      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-2">{right}</div>
    </footer>
  )
}

/**
 * The plan limit closest to being used up, as a small meter: "5-hour limit ▬▬ 62%". Amber from
 * QUOTA_WARNING on, red when reached; the reset time shows from QUOTA_WARNING on.
 */
export function QuotaStatus({ pools }: { pools: QuotaPool[] }) {
  const meter = highestLimit(pools)
  if (!meter) return null
  const used = Math.min(100, Math.max(0, Math.round(meter.usedPercent ?? 0)))
  const reached = meter.status === "exceeded" || used >= 100
  const close = reached || used >= QUOTA_WARNING
  const reset = meter.resetsAt ? resetText(meter.resetsAt) : ""
  return (
    <span
      title={`${meter.label}: ${reached ? "reached" : `${used}% used`}${reset ? `, resets ${reset}` : ""}. Details under Settings.`}
      className={cn(
        "flex shrink-0 items-center gap-1.5 tabular-nums",
        reached ? "text-destructive" : close && "text-amber-600 dark:text-amber-400"
      )}
    >
      {meter.label}
      <span aria-hidden className="h-1 w-10 overflow-hidden rounded-full bg-muted-foreground/25">
        <span
          className={cn("block h-full rounded-full", reached ? "bg-destructive" : close ? "bg-amber-500" : "bg-muted-foreground/70")}
          style={{ width: `${used}%` }}
        />
      </span>
      {reached ? "reached" : `${used}%`}
      {close && reset && <span className="text-muted-foreground">· resets {reset}</span>}
    </span>
  )
}

/**
 * How full the context window is: a small ring that fills clockwise (blue up to 50%, yellow above,
 * red above 80%) and the percentage. Clicking it opens the settings dialog, which has the details
 * (`onOpen`).
 */
export function ContextStatus({ usage, onOpen }: { usage: Usage | null; onOpen: () => void }) {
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
          <button
            type="button"
            aria-label={label}
            aria-haspopup="dialog"
            onClick={onOpen}
            className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[calc(var(--radius)-3px)] px-1 tabular-nums outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 dark:hover:bg-muted/50"
          />
        }
      >
        <svg viewBox="0 0 16 16" className="size-3.5 -rotate-90" aria-hidden>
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
        Context {Math.round(share)}%
      </TooltipTrigger>
      <TooltipContent side="top">
        <span className="block font-medium tabular-nums">{exact} of the context window used</span>
        {counts && <span className="block tabular-nums opacity-70">{counts}</span>}
        <span className="block opacity-70">Click for details</span>
      </TooltipContent>
    </Tooltip>
  )
}
