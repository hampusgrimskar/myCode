import { CheckIcon } from "lucide-react"

import { AgentIcon } from "@/components/agent-icon"
import { Logo } from "@/components/logo"
import {
  describeOption,
  isMainOption,
  type ConnectorInfo,
  type SessionInfo,
} from "@/lib/agent"
import { cn } from "@/lib/utils"

interface AgentChoiceProps {
  connectors: ConnectorInfo[]
  selectedId: string | null
  /** The selected connector's session; null while it starts. */
  session: SessionInfo | null
  /** Why a connector could not start, by id. */
  startErrors: Record<string, string>
  disabled: boolean
  onSelect: (id: string) => void
  /** The folder picker, below the agents: both are chosen here before the first prompt. */
  folderPicker: React.ReactNode
}

/**
 * Shown in an empty conversation: the agent it will use. Fixed once the first prompt is sent;
 * New session starts another conversation, with another agent if wanted.
 */
export function AgentChoice({
  connectors,
  selectedId,
  session,
  startErrors,
  disabled,
  onSelect,
  folderPicker,
}: AgentChoiceProps) {
  return (
    <div className="flex flex-col items-center gap-6 py-8 text-center">
      <Logo className="h-8 w-auto text-muted-foreground/60" />
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-medium">Start a conversation</h2>
        <p className="text-muted-foreground">
          Choose an agent and a folder. The agent stays for the whole conversation.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Agent"
        className="grid w-full max-w-md grid-cols-1 gap-3 sm:grid-cols-2"
      >
        {connectors.map((connector) => {
          const selected = connector.id === selectedId
          const error = startErrors[connector.id]
          const summary =
            selected && session?.connectorId === connector.id
              ? session.options
                  .filter(isMainOption)
                  .map(describeOption)
                  .filter(Boolean)
                  .join(" · ")
              : null
          const status = error
            ? error
            : selected && !session
              ? "Starting…"
              : summary || (selected ? "Ready" : "")
          return (
            <button
              key={connector.id}
              type="button"
              role="radio"
              aria-checked={selected}
              // Picking the one that failed tries again.
              disabled={disabled || (selected && !error)}
              title={error}
              onClick={() => onSelect(connector.id)}
              className={cn(
                "flex min-w-0 flex-col gap-1 rounded-lg border p-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none",
                selected ? "border-foreground/40 bg-muted/60" : "border-border",
                disabled && !selected && "opacity-50"
              )}
            >
              <span className="flex items-center gap-2 font-medium">
                <AgentIcon connectorId={connector.id} className="size-5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{connector.name}</span>
                {selected && !error && <CheckIcon className="size-4 shrink-0" />}
              </span>
              <span
                className={cn(
                  "line-clamp-2 min-h-[2lh] text-xs",
                  error ? "text-destructive" : "text-muted-foreground"
                )}
              >
                {status}
              </span>
            </button>
          )
        })}
      </div>
      <div className="w-full max-w-md">{folderPicker}</div>
    </div>
  )
}
