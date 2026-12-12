import { useState } from "react"

import { AgentIcon } from "@/components/agent-icon"
import { Input } from "@/components/ui/input"

/**
 * Where you are, as a breadcrumb in the header: the agent and folder (muted), then the open
 * session's name; a click on the name renames it.
 */
export function SessionTitle({
  title,
  connectorId,
  folder,
  onRename,
}: {
  title: string
  connectorId: string
  folder: string
  onRename: (title: string) => void
}) {
  const folderName = folder.replace(/\/+$/, "").split("/").pop() || folder
  const [name, setName] = useState<string | null>(null)
  const save = () => {
    if (name !== null && name.trim() && name.trim() !== title) onRename(name.trim())
    setName(null)
  }
  const crumbs = (
    <span className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground" title={folder}>
      <AgentIcon connectorId={connectorId} className="size-3.5" />
      <span className="max-w-40 truncate">{folderName}</span>
      <span aria-hidden className="text-muted-foreground/50">/</span>
    </span>
  )
  if (name !== null) {
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        {crumbs}
      <Input
        autoFocus
        aria-label="Session name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save()
          if (event.key === "Escape") setName(null)
        }}
        className="h-7 w-72 max-w-full min-w-0"
      />
      </span>
    )
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {crumbs}
    <button
      type="button"
      title="Rename this session"
      aria-label={`Session: ${title}. Rename`}
      onClick={() => setName(title)}
      className="-ml-1 min-w-0 truncate rounded-md px-1 py-1 text-left text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {title}
    </button>
    </span>
  )
}
