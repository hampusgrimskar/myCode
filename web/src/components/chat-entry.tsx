import { memo, useMemo } from "react"
import { AgentIcon } from "@/components/agent-icon"
import { Markdown } from "@/components/markdown"
import { PermissionCard } from "@/components/permission-card"
import { SubagentCard } from "@/components/subagent-card"
import { ThoughtEntry } from "@/components/thought-entry"
import { ToolCallEntry } from "@/components/tool-call-entry"
import type { ChatEntry as Entry, Subagent } from "@/lib/agent"
import { parseReply } from "@/lib/reply-blocks"
import { useSmoothText } from "@/lib/use-smooth-text"
import { cn } from "@/lib/utils"
import { ChoicesCard } from "@/components/choices-card"
import { InputCard } from "@/components/input-card"
import { QuickReplies } from "@/components/quick-replies"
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
  /** Answers the reply's choices and input blocks (lib/reply-blocks.ts) with a message; only the latest reply. */
  onChoose?: (text: string, kind?: "choice" | "input") => void
  /** Sends a quick reply of the reply's replies block as a message; only the latest reply. */
  onQuickReply?: (text: string) => void
  /** The answer already given to the reply's choices or input (the next message, if it is one). */
  chosen?: string
}

/**
 * One entry of a conversation: the session's own, or a subagent's in the right panel. Memoized:
 * long conversations have hundreds, and most do not change when the page around them does.
 */
export const ChatEntry = memo(ChatEntryView, (a, b) =>
  a.entry === b.entry &&
  a.active === b.active &&
  a.anchor === b.anchor &&
  a.onChoose === b.onChoose &&
  a.onQuickReply === b.onQuickReply &&
  a.chosen === b.chosen &&
  a.onAnswerPermission === b.onAnswerPermission &&
  // `links` is a new object on every render of the page; compare what is in it.
  a.links.subagents === b.links.subagents &&
  a.links.selected === b.links.selected &&
  a.links.onOpen === b.links.onOpen
)

function ChatEntryView({
  entry,
  active,
  onAnswerPermission,
  links,
  anchor,
  onChoose,
  onQuickReply,
  chosen,
}: ChatEntryProps) {
  switch (entry.role) {
    case "user":
      // An answer picked in a choices card shows on the card (AgentReply), not as a message.
      if (entry.choice) return null
      return (
        <div data-turn={anchor ? "" : undefined} className="self-end max-w-[80%] rounded-lg bg-muted px-3 py-2">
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
      return (
        <AgentReply
          text={entry.text}
          streaming={active}
          onChoose={onChoose}
          onQuickReply={onQuickReply}
          chosen={chosen}
        />
      )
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
    case "switch":
      return (
        <div role="separator" aria-label={`Switched to ${entry.name}`} className="flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          <AgentIcon connectorId={entry.connectorId} className="size-3.5 shrink-0" />
          <span>Switched to {entry.name}</span>
          <div className="h-px flex-1 bg-border" />
        </div>
      )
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

/**
 * An agent's reply; its blocks (lib/reply-blocks.ts) become a card with buttons or a field below
 * it, quick replies under that. A ```title block is only hidden: the server stores it.
 */
function AgentReply({
  text: fullText,
  streaming,
  onChoose,
  onQuickReply,
  chosen,
}: {
  text: string
  /** Streams in on screen: revealed at a steady pace (lib/use-smooth-text.ts). */
  streaming: boolean
  onChoose?: (text: string, kind?: "choice" | "input") => void
  onQuickReply?: (text: string) => void
  chosen?: string
}) {
  const text = useSmoothText(fullText, streaming)
  const reply = useMemo(() => parseReply(text), [text])
  const { questions, input, replies, pending } = reply
  if (text === reply.text) return <Markdown text={text} images />
  // Answerable once the reply is complete.
  const answer = pending ? undefined : onChoose
  const answerInput = answer && ((value: string) => answer(value, "input"))
  return (
    <div className="flex flex-col gap-3">
      {reply.text && <Markdown text={reply.text} images />}
      {questions.length > 0 && (
        // A new key when the questions change (a later block arrived), so no picks carry over.
        <ChoicesCard
          key={questions.map((q) => q.question).join("\n")}
          questions={questions}
          onAnswer={answer && ((text) => answer(text))}
          answer={chosen}
        />
      )}
      {input && <InputCard key={input.question} request={input} onAnswer={answerInput} answer={chosen} />}
      {replies.length > 0 && !pending && onQuickReply && chosen === undefined && (
        <QuickReplies replies={replies} onReply={onQuickReply} />
      )}
      {pending === "choices" && <div className="text-xs text-muted-foreground">Writing the options…</div>}
      {pending === "input" && <div className="text-xs text-muted-foreground">Writing the question…</div>}
    </div>
  )
}
