import { useState } from "react"
import { ShieldCheckIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { ConnectorInfo } from "@/lib/agent"
import { AUTO_KINDS, type AutoApproveRules, type AutoKindId } from "@/lib/auto-approve"

interface AutoApproveButtonProps {
  rules: AutoApproveRules
  connectors: ConnectorInfo[]
  onChange: (rules: AutoApproveRules) => void
}

/** Opens the auto-approve settings; next to the theme switch. */
export function AutoApproveButton({ rules, connectors, onChange }: AutoApproveButtonProps) {
  const [open, setOpen] = useState(false)
  const on = rules.kinds.length > 0 || Object.values(rules.mcp).some((servers) => servers.length > 0)
  const label = on ? "Auto-approve settings (some requests are approved automatically)" : "Auto-approve settings"

  const toggleKind = (id: AutoKindId, checked: boolean) =>
    onChange({
      ...rules,
      kinds: checked ? [...rules.kinds.filter((k) => k !== id), id] : rules.kinds.filter((k) => k !== id),
    })
  const removeServer = (connectorId: string, server: string) => {
    const { [connectorId]: servers = [], ...others } = rules.mcp
    const left = servers.filter((s) => s !== server)
    onChange({ ...rules, mcp: left.length > 0 ? { ...others, [connectorId]: left } : others })
  }

  // Agents that have approved servers; a connector that is gone still shows under its id.
  const withServers = Object.entries(rules.mcp).filter(([, servers]) => servers.length > 0)

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="hover:bg-sidebar-accent"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ShieldCheckIcon className={on ? "text-foreground" : "text-muted-foreground"} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Auto-approve</DialogTitle>
            <DialogDescription>
              Requests of these kinds are answered with “allow once” instead of asking you. For all
              conversations and agents. What an agent allows by itself is not changed, and
              requests without an “allow once” answer are still asked.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {AUTO_KINDS.map((kind) => (
              <label key={kind.id} className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  checked={rules.kinds.includes(kind.id)}
                  onChange={(event) => toggleKind(kind.id, event.target.checked)}
                />
                <span className="min-w-0">
                  <span className="block font-medium">{kind.name}</span>
                  <span className="block text-xs text-muted-foreground">{kind.description}</span>
                </span>
              </label>
            ))}
          </div>
          <hr className="border-border" />
          <div className="flex flex-col gap-2">
            <div className="font-medium">MCP servers</div>
            {withServers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                An MCP tool is not covered by the kinds above. Choose “Auto-approve” on one of its
                requests to approve all tools of its server for that agent. Only Claude Code names
                the server.
              </p>
            ) : (
              withServers.map(([connectorId, servers]) => (
                <div key={connectorId}>
                  <div className="text-xs text-muted-foreground">
                    {connectors.find((c) => c.id === connectorId)?.name ?? connectorId}
                  </div>
                  <ul className="mt-1 flex flex-col gap-1">
                    {servers.map((server) => (
                      <li key={server} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1">
                        <span className="min-w-0 truncate font-mono text-xs">{server}</span>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Stop approving ${server} automatically`}
                          title="Remove"
                          onClick={() => removeServer(connectorId, server)}
                        >
                          <XIcon />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
