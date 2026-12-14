import { useEffect, type ReactElement } from "react"
import { ArrowDownIcon, ArrowUpIcon, RefreshCwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { SyncInfo, SyncResultInfo } from "@/lib/agent"
import { cn } from "@/lib/utils"

interface SyncButtonsProps {
  sync: SyncInfo
  result: SyncResultInfo
  /** A reply is running or a session starting: git stays out of the way. */
  disabled: boolean
  onSync: (action: "fetch" | "pull" | "push") => void
}

/** A button with a tooltip that says what it does (also while it is disabled). */
function WithTip({ tip, children }: { tip: string; children: ReactElement }) {
  return (
    <Tooltip>
      {/* A disabled button gets no pointer events: the span around it shows the tooltip. */}
      <TooltipTrigger delay={300} render={<span className="inline-flex" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  )
}

/** Fetch, pull and push, with how far the branch is ahead of / behind its upstream. */
export function SyncButtons({
  sync,
  result,
  disabled,
  onSync,
}: SyncButtonsProps) {
  const working = result.status === "working"
  if (!sync.hasRemote) return null
  const pullable = sync.upstream !== null
  return (
    <>
      <WithTip tip="Fetch: look for new commits and branches on the remote">
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={disabled || working}
          onClick={() => onSync("fetch")}
          className="shrink-0 text-muted-foreground hover:text-foreground"
        >
          {working && result.action === "fetch" ? <Spinner /> : <RefreshCwIcon />}
          <span className="sr-only">Fetch</span>
        </Button>
      </WithTip>
      <WithTip
        tip={
          pullable
            ? `Pull from ${sync.upstream} (fast-forward only): ${sync.behind ? `${sync.behind} new` : "nothing new since the last fetch"}`
            : "No upstream yet: push first"
        }
      >
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled || working || !pullable}
          onClick={() => onSync("pull")}
          className="shrink-0 gap-1 px-1.5 font-mono text-muted-foreground hover:text-foreground"
        >
          {working && result.action === "pull" ? <Spinner /> : <ArrowDownIcon />}
          {pullable && sync.behind > 0 ? sync.behind : null}
          <span className="sr-only">Pull</span>
        </Button>
      </WithTip>
      <WithTip
        tip={
          pullable
            ? `Push to ${sync.upstream}: ${sync.ahead ? `${sync.ahead} to push` : "nothing to push"}`
            : "Push and set the upstream"
        }
      >
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled || working}
          onClick={() => onSync("push")}
          className="shrink-0 gap-1 px-1.5 font-mono text-muted-foreground hover:text-foreground"
        >
          {working && result.action === "push" ? <Spinner /> : <ArrowUpIcon />}
          {sync.ahead > 0 ? sync.ahead : null}
          <span className="sr-only">Push</span>
        </Button>
      </WithTip>
    </>
  )
}

/** What git said to the last pull or push; a success fades away, an error stays. */
export function SyncNote({
  result,
  onClear,
}: {
  result: SyncResultInfo
  onClear: () => void
}) {
  useEffect(() => {
    if (result.status !== "done") return
    const timer = setTimeout(onClear, 6000)
    return () => clearTimeout(timer)
  }, [result, onClear])
  if (result.status !== "done" && result.status !== "error") return null
  const error = result.status === "error"
  return (
    <p
      role={error ? "alert" : "status"}
      title={result.text}
      className={cn(
        "min-w-0 truncate text-xs",
        error ? "text-destructive" : "text-muted-foreground"
      )}
    >
      {error ? `${result.action} failed: ` : ""}
      {result.text}
    </p>
  )
}
