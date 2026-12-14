import { Button } from "@/components/ui/button"

interface QuickRepliesProps {
  replies: string[]
  /** Sends the text as the user's next message. */
  onReply: (text: string) => void
}

/** The agent's ```replies block (lib/reply-blocks.ts): likely answers, one button each. */
export function QuickReplies({ replies, onReply }: QuickRepliesProps) {
  return (
    <div role="group" aria-label="Suggested replies" className="flex flex-wrap gap-2">
      {replies.map((reply) => (
        <Button key={reply} size="sm" variant="outline" onClick={() => onReply(reply)}>
          {reply}
        </Button>
      ))}
    </div>
  )
}
