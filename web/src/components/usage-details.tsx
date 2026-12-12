import { costText, tokens } from "@/components/plan-panel"
import { Button } from "@/components/ui/button"
import type { Usage } from "@/lib/agent"
import { QUOTA_WARNING, resetText, type QuotaPool } from "@/lib/quota"
import { cn } from "@/lib/utils"

function Bar({ percent, label }: { percent: number; label: string }) {
  const full = percent >= QUOTA_WARNING
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-full bg-muted"
    >
      <div
        className={cn("h-full rounded-full bg-foreground/70", full && "bg-amber-500", percent >= 100 && "bg-destructive")}
        style={{ width: `${Math.min(100, Math.max(percent, 1))}%` }}
      />
    </div>
  )
}

/** The plan's limits (Claude Code): one bar per limit, with when it resets. */
export function QuotaDetails({ pools }: { pools: QuotaPool[] }) {
  const shown = pools.filter((pool) => pool.meters.length > 0)
  if (shown.length === 0) return null
  return (
    <section aria-label="Plan usage" className="flex flex-col gap-3">
      {shown.map((pool) => (
        <div key={pool.label} className="flex flex-col gap-2">
          <span className="font-medium">{pool.label}</span>
          {pool.meters.map((meter) => (
            <div key={meter.label} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-4 text-xs">
                <span>{meter.label}</span>
                <span className="text-muted-foreground tabular-nums">
                  {meter.usedPercent !== null && (
                    <span
                      className={cn(
                        "text-foreground",
                        meter.usedPercent >= QUOTA_WARNING && "text-amber-600 dark:text-amber-400"
                      )}
                    >
                      {Math.round(meter.usedPercent)}%
                    </span>
                  )}
                  {meter.resetsAt && ` · resets ${resetText(meter.resetsAt)}`}
                </span>
              </div>
              {meter.usedPercent !== null && <Bar percent={meter.usedPercent} label={meter.label} />}
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}

/** The context window in detail, for the settings dialog. */
export function UsageDetails({ usage, onCompact }: { usage: Usage; onCompact?: () => void }) {
  const percent = Math.round(usage.percent)
  const full = percent >= 80
  return (
    <section aria-label="Usage" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-medium">Context window</span>
        <span className={cn("tabular-nums", full && "text-amber-600 dark:text-amber-400")}>
          {percent}%
          {usage.used !== null && usage.size !== null && (
            <span className="text-muted-foreground">
              {" "}
              · {tokens(usage.used)} of {tokens(usage.size)} tokens
            </span>
          )}
        </span>
      </div>
      <Bar percent={percent} label="Context window used" />
      {usage.parts && usage.parts.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs">
          {usage.parts.map((part) => (
            <li key={part.name} className="flex justify-between gap-4">
              <span className="text-muted-foreground">{part.name}</span>
              <span className="tabular-nums">
                {part.tokens !== null && `${tokens(part.tokens)} tokens · `}
                {+part.percent.toFixed(1)}%
              </span>
            </li>
          ))}
        </ul>
      )}
      {(usage.model || usage.cost) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
          {usage.model && (
            <>
              <dt className="text-muted-foreground">Model</dt>
              <dd className="text-right">{usage.model}</dd>
            </>
          )}
          {usage.cost && (
            <>
              <dt className="text-muted-foreground">This session</dt>
              <dd className="text-right tabular-nums">{costText(usage.cost)}</dd>
            </>
          )}
        </dl>
      )}
      {onCompact && (
        <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>Summarize the conversation to free up the context window.</span>
          <Button size="xs" variant="outline" onClick={onCompact}>
            Compact
          </Button>
        </div>
      )}
    </section>
  )
}
