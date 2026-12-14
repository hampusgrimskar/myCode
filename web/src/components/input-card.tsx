import { useState } from "react"
import { PencilLineIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { InputRequest } from "@/lib/reply-blocks"

interface InputCardProps {
  request: InputRequest
  /** Sends the value as the user's next message; absent when it can no longer be answered. */
  onAnswer?: (text: string) => void
  /** The value sent before (also in a replayed session): shown, no longer editable. */
  answer?: string
}

/**
 * The value an agent asks for in an ```input block (lib/reply-blocks.ts): its question and a field.
 * The answer is a normal message, so the user can also type something else below.
 */
export function InputCard({ request, onAnswer, answer }: InputCardProps) {
  const [value, setValue] = useState(request.default ?? "")
  // Sent from this card: the value stays shown while the reply to it comes in.
  const [sent, setSent] = useState(false)
  const open = !!onAnswer && !sent && answer === undefined
  const shown = answer ?? value
  const empty = shown.trim() === ""

  const send = () => {
    if (!open || empty) return
    setSent(true)
    onAnswer(value.trim())
  }

  const label = `input-${request.question}`
  const field = {
    "aria-labelledby": label,
    value: shown,
    placeholder: request.placeholder,
    readOnly: !open,
    onChange: (event: { target: { value: string } }) => setValue(event.target.value),
  }

  return (
    <div role="group" aria-label="Question from the agent" className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-start gap-2 font-medium">
        <PencilLineIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span id={label}>{request.question}</span>
      </div>
      {request.multiline ? (
        <Textarea
          {...field}
          rows={4}
          onKeyDown={(event) => {
            // Enter adds a line here; Ctrl/Cmd+Enter sends.
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              send()
            }
          }}
        />
      ) : (
        <Input
          {...field}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault()
              send()
            }
          }}
        />
      )}
      {open && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {request.multiline ? "Ctrl+Enter sends. " : ""}Or type another answer below.
          </span>
          <Button size="sm" disabled={empty} onClick={send}>
            Send
          </Button>
        </div>
      )}
    </div>
  )
}
