import { memo } from "react"
import { Markdown } from "@/components/markdown"
import { PermissionCard } from "@/components/permission-card"
import { SubagentCard } from "@/components/subagent-card"
import { ThoughtEntry } from "@/components/thought-entry"
import { ToolCallEntry } from "@/components/tool-call-entry"
import type { ChatEntry as Entry, Subagent } from "@/lib/agent"
import { cn } from "@/lib/utils"
import { ImageThumb } from "@/components/image-thumb"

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
  /** Mark a user prompt for the conversation's navigation (conversation-nav.tsx). */
  anchor?: boolean
}

/**
 * One entry of a conversation: the session's own, or a subagent's in the right panel. Memoized:
 * long conversations have hundreds, and most do not change when the page around them does.
 */
export const ChatEntry = memo(ChatEntryView, (a, b) =>
  a.entry === b.entry &&
  a.active === b.active &&
  a.anchor === b.anchor &&
  a.onAnswerPermission === b.onAnswerPermission &&
  // `links` is a new object on every render of the page; compare what is in it.
  a.links.subagents === b.links.subagents &&
  a.links.selected === b.links.selected &&
  a.links.onOpen === b.links.onOpen
)

function ChatEntryView({ entry, active, onAnswerPermission, links, anchor }: ChatEntryProps) {
  switch (entry.role) {
    case "user":
      return (
        <div data-turn={anchor ? "" : undefined} className="self-end max-w-[80%] rounded-lg bg-muted px-3 py-2">
          {entry.target && <div className="text-xs text-muted-foreground">To {entry.target}</div>}
          {entry.images && (
            <div className="my-1 flex flex-wrap gap-2">
              {entry.images.map((image, i) => (
                <ImageThumb
                  key={i}
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt={`Attached image ${i + 1}`}
                />
              ))}
            </div>
          )}
          <div className="whitespace-pre-wrap">{entry.text}</div>
        </div>
      )
    case "agent":
      return <Markdown text={entry.text} images />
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
