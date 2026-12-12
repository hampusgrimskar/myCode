import { Markdown } from "@/components/markdown"
import { PermissionCard } from "@/components/permission-card"
import { SubagentCard } from "@/components/subagent-card"
import { ThoughtEntry } from "@/components/thought-entry"
import { ToolCallEntry } from "@/components/tool-call-entry"
import type { ChatEntry as Entry, Subagent } from "@/lib/agent"
import { cn } from "@/lib/utils"

/** What the subagent cards of a conversation need. */
export interface SubagentLinks {
  subagents: Record<string, Subagent>
  /** The one shown in the right panel. */
  selected: string | null
  onOpen: (id: string) => void
}

interface ChatEntryProps {
  entry: Entry
  /** The newest entry of a running reply (a thought is then still going on). */
  active: boolean
  onAnswerPermission: (id: string, optionId: string | null) => void
  links: SubagentLinks
}

/** One entry of a conversation: the session's own, or a subagent's in the right panel. */
export function ChatEntry({ entry, active, onAnswerPermission, links }: ChatEntryProps) {
  switch (entry.role) {
    case "user":
      return (
        <div className="self-end max-w-[80%] rounded-lg bg-muted px-3 py-2">
          {entry.target && <div className="text-xs text-muted-foreground">To {entry.target}</div>}
          {entry.images && (
            <div className="my-1 flex flex-wrap gap-2">
              {entry.images.map((image, i) => (
                <img
                  key={i}
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt={`Attached image ${i + 1}`}
                  className="max-h-48 max-w-full rounded-md border"
                />
              ))}
            </div>
          )}
          <div className="whitespace-pre-wrap">{entry.text}</div>
        </div>
      )
    case "agent":
      return <Markdown text={entry.text} />
    case "thought":
      return (
        <ThoughtEntry text={entry.text} started={entry.started} updated={entry.updated} active={active} />
      )
    case "permission":
      return (
        <PermissionCard
          request={entry.request}
          answer={entry.answer}
          onAnswer={(optionId) => onAnswerPermission(entry.request.id, optionId)}
        />
      )
    case "tool":
      return (
        <ToolCallEntry call={entry.call} permission={entry.permission} onAnswer={onAnswerPermission} />
      )
    case "subagent": {
      const subagent = links.subagents[entry.id]
      if (!subagent) return null
      return (
        <SubagentCard
          subagent={subagent}
          selected={links.selected === entry.id}
          onOpen={links.onOpen}
          onAnswerPermission={onAnswerPermission}
        />
      )
    }
    case "notice":
    case "error":
      return (
        <div
          role={entry.role === "error" ? "alert" : "status"}
          className={cn(
            "text-xs",
            entry.role === "error" ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {entry.text}
        </div>
      )
  }
}
