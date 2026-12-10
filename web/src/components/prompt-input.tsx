import { useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowUpIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { ConnectorInfo } from "@/lib/agent"

interface PromptInputProps {
  connectors: ConnectorInfo[]
  disabled: boolean
  /** Returns false if the prompt could not be sent (the text is then kept). */
  onSubmit: (connector: ConnectorInfo, text: string) => boolean
}

/** Prompt box with the connector picker at the right, next to the send button. */
export function PromptInput({ connectors, disabled, onSubmit }: PromptInputProps) {
  const [text, setText] = useState("")
  const [connectorId, setConnectorId] = useState<string | null>(null)
  const connector = connectors.find((c) => c.id === connectorId) ?? connectors[0]
  const canSend = !disabled && Boolean(connector) && text.trim().length > 0

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (canSend && onSubmit(connector, text.trim())) setText("")
  }

  // Enter sends, Shift+Enter adds a new line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
  }

  return (
    <form onSubmit={submit}>
      <InputGroup>
        <InputGroupTextarea
          aria-label="Prompt"
          placeholder="Ask the agent…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={disabled}
          rows={3}
        />
        <InputGroupAddon align="block-end" className="justify-end gap-2">
          <Select
            items={connectors.map((c) => ({ value: c.id, label: c.name }))}
            value={connector?.id ?? null}
            onValueChange={(value) => setConnectorId(value as string)}
            disabled={connectors.length === 0}
          >
            <SelectTrigger size="sm" aria-label="Connector">
              <SelectValue placeholder="No connectors" />
            </SelectTrigger>
            <SelectContent>
              {connectors.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* aria-disabled, not disabled: InputGroup dims itself when any child is disabled. */}
          <InputGroupButton
            type="submit"
            variant="default"
            size="icon-xs"
            className="rounded-full aria-disabled:pointer-events-none aria-disabled:opacity-50"
            aria-disabled={!canSend}
            aria-label="Send"
          >
            <ArrowUpIcon />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
