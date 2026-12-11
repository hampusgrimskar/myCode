import { useEffect, useMemo, useRef, useState } from "react"

import { DiffView, parseDiff, withContext } from "@/components/diff-view"
import { Button } from "@/components/ui/button"
import type { ProposalInfo } from "@/lib/agent"

/** Lines of context around each change in the short view. */
const CONTEXT = 3

/**
 * The change a file edit would make, shown while the agent waits for the user's answer: a few
 * lines around each change, or the whole file.
 */
export function ProposalPreview({ proposal }: { proposal: ProposalInfo }) {
  const [whole, setWhole] = useState(false)
  const lines = useMemo(
    () => (proposal.error ? [] : parseDiff(proposal.text)),
    [proposal]
  )
  const shown = useMemo(
    () => (whole ? lines : withContext(lines, CONTEXT)),
    [lines, whole]
  )
  const hidesLines = shown.some((line) => line.kind === "gap")
  const unchanged = !proposal.error && proposal.added + proposal.removed === 0

  // Showing the whole file starts at the first change, not at the top of a long file.
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const first = el.querySelector<HTMLElement>("[data-change]")
    el.scrollTop = whole && first ? Math.max(0, first.offsetTop - 48) : 0
  }, [whole])

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-muted-foreground">
            {proposal.isNew ? "New file" : "Change to"}
          </span>
          <span className="min-w-0 truncate font-mono" title={proposal.path}>
            {proposal.displayPath}
          </span>
          {!proposal.error && !unchanged && (
            <span className="shrink-0 font-mono">
              <span className="text-green-600 dark:text-green-400">
                +{proposal.added}
              </span>{" "}
              <span className="text-red-600 dark:text-red-400">
                −{proposal.removed}
              </span>
            </span>
          )}
        </span>
        {(hidesLines || whole) && (
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0"
            onClick={() => setWhole((value) => !value)}
          >
            {whole ? "Show changes only" : "Show whole file"}
          </Button>
        )}
      </div>

      {proposal.error ? (
        <p className="text-xs text-muted-foreground">{proposal.error}</p>
      ) : unchanged ? (
        <p className="text-xs text-muted-foreground">
          This would not change the file.
        </p>
      ) : (
        <div
          ref={scroller}
          className="relative max-h-72 overflow-auto rounded border bg-background"
        >
          <DiffView lines={shown} path={proposal.path} />
        </div>
      )}
      {proposal.note && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          {proposal.note}
        </p>
      )}
      {proposal.partial && (
        <p className="text-xs text-muted-foreground">
          Large file: only the parts around the changes are shown.
        </p>
      )}
    </div>
  )
}
