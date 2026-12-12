import { costText, tokens } from "@/components/plan-panel"
import { Button } from "@/components/ui/button"
import type { Usage } from "@/lib/agent"
import { cn } from "@/lib/utils"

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
      <div
        role="progressbar"
        aria-label="Context window used"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn("h-full rounded-full bg-foreground/70", full && "bg-amber-500")}
          style={{ width: `${Math.min(100, Math.max(percent, 1))}%` }}
        />
      </div>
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
